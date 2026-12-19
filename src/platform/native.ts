/**
 * Native bridge: secret vault + provider requests.
 *
 * Long-lived API keys never live in the page. They are stored by the operating system's credential
 * protection and used only by native code, which adds the auth header and talks to the provider:
 *   - Windows (Electron): Electron safeStorage (Windows DPAPI), requests made in the main process.
 *   - Android (Capacitor): a key in the Android Keystore encrypts the secrets; requests made in Java.
 *   - Browser (development only): secrets held in memory for this tab, requests made with fetch.
 *
 * The page only ever sees whether a key is present and its last 4 characters.
 */

export type Provider = 'anthropic' | 'elevenlabs';
export type SecretName = 'anthropic' | 'elevenlabs';

export interface ProviderRequest {
  provider: Provider;
  method: 'GET' | 'POST';
  path: string;
  body?: string;
  stream?: boolean;
}

export interface ProviderResponse {
  status: number;
  body: string;
}

export interface NativeBridge {
  kind: 'electron' | 'android' | 'web';
  setSecret(name: SecretName, value: string): Promise<void>;
  deleteSecret(name: SecretName): Promise<void>;
  secretStatus(name: SecretName): Promise<{ present: boolean; tail?: string }>;
  /** 32 random bytes kept in the vault; used to encrypt the local database. */
  dataKey(): Promise<Uint8Array>;
  /** Make a provider request. With stream:true, raw response text arrives through onChunk as it comes. */
  request(req: ProviderRequest, onChunk?: (text: string) => void, signal?: AbortSignal): Promise<ProviderResponse>;
}

/** Only these provider endpoints can be called through the bridge (the native side checks the same list). */
export const ALLOWED: Record<Provider, { base: string; paths: RegExp[] }> = {
  anthropic: { base: 'https://api.anthropic.com', paths: [/^\/v1\/messages$/, /^\/v1\/models(\?[\w=&%.-]*)?$/] },
  elevenlabs: { base: 'https://api.elevenlabs.io', paths: [/^\/v1\/voices$/, /^\/v1\/user$/, /^\/v1\/models$/] },
};

export function isAllowed(req: ProviderRequest): boolean {
  const a = ALLOWED[req.provider];
  return !!a && a.paths.some((r) => r.test(req.path));
}

const b64ToBytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const bytesToB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

// ---- Electron ---------------------------------------------------------------------------------
interface ElectronApi {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on(channel: string, cb: (payload: unknown) => void): () => void;
}

function electronBridge(api: ElectronApi): NativeBridge {
  return {
    kind: 'electron',
    setSecret: async (name, value) => { await api.invoke('vault:set', { name, value }); },
    deleteSecret: async (name) => { await api.invoke('vault:delete', { name }); },
    secretStatus: async (name) => (await api.invoke('vault:status', { name })) as { present: boolean; tail?: string },
    dataKey: async () => b64ToBytes((await api.invoke('vault:dataKey')) as string),
    request: async (req, onChunk, signal) => {
      const id = crypto.randomUUID();
      const off = api.on('net:chunk', (p) => {
        const m = p as { id: string; data: string };
        if (m.id === id) onChunk?.(m.data);
      });
      const abort = () => { void api.invoke('net:abort', { id }); };
      signal?.addEventListener('abort', abort);
      try {
        return (await api.invoke('net:request', { id, ...req })) as ProviderResponse;
      } finally {
        off();
        signal?.removeEventListener('abort', abort);
      }
    },
  };
}

// ---- Android (Capacitor plugin "PlNative") ------------------------------------------------------
interface CapPlugin {
  setSecret(o: { name: string; value: string }): Promise<void>;
  deleteSecret(o: { name: string }): Promise<void>;
  secretStatus(o: { name: string }): Promise<{ present: boolean; tail?: string }>;
  dataKey(): Promise<{ key: string }>;
  request(o: ProviderRequest & { id: string }): Promise<ProviderResponse>;
  abort(o: { id: string }): Promise<void>;
  addListener(ev: string, cb: (p: { id: string; data: string }) => void): Promise<{ remove: () => Promise<void> }>;
}

function androidBridge(p: CapPlugin): NativeBridge {
  return {
    kind: 'android',
    setSecret: (name, value) => p.setSecret({ name, value }),
    deleteSecret: (name) => p.deleteSecret({ name }),
    secretStatus: (name) => p.secretStatus({ name }),
    dataKey: async () => b64ToBytes((await p.dataKey()).key),
    request: async (req, onChunk, signal) => {
      const id = crypto.randomUUID();
      const handle = await p.addListener('chunk', (m) => { if (m.id === id) onChunk?.(m.data); });
      const abort = () => { void p.abort({ id }); };
      signal?.addEventListener('abort', abort);
      try {
        return await p.request({ ...req, id });
      } finally {
        await handle.remove();
        signal?.removeEventListener('abort', abort);
      }
    },
  };
}

// ---- Browser (development) ------------------------------------------------------------------------
function webBridge(): NativeBridge {
  const secrets = new Map<string, string>();
  return {
    kind: 'web',
    setSecret: async (n, v) => { secrets.set(n, v.trim()); },
    deleteSecret: async (n) => { secrets.delete(n); },
    secretStatus: async (n) => { const v = secrets.get(n); return v ? { present: true, tail: v.slice(-4) } : { present: false }; },
    dataKey: async () => {
      // Development only: a per-browser key in localStorage. The packaged apps keep it in the OS vault.
      const k = 'pl.dev.dataKey';
      let v = localStorage.getItem(k);
      if (!v) { v = bytesToB64(crypto.getRandomValues(new Uint8Array(32))); localStorage.setItem(k, v); }
      return b64ToBytes(v);
    },
    request: async (req, onChunk, signal) => {
      if (!isAllowed(req)) return { status: 400, body: JSON.stringify({ error: { message: 'endpoint not allowed' } }) };
      const key = secrets.get(req.provider);
      if (!key) return { status: 401, body: JSON.stringify({ error: { message: 'no API key' } }) };
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (req.provider === 'anthropic') Object.assign(headers, { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
      else headers['xi-api-key'] = key;
      const r = await fetch(ALLOWED[req.provider].base + req.path, { method: req.method, headers, body: req.body, signal });
      if (!req.stream || !r.body) return { status: r.status, body: await r.text() };
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let all = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const s = dec.decode(value, { stream: true });
        all += s;
        onChunk?.(s);
      }
      return { status: r.status, body: r.ok ? '' : all };
    },
  };
}

let cached: NativeBridge | null = null;
export function native(): NativeBridge {
  if (cached) return cached;
  const g = globalThis as unknown as {
    plElectron?: ElectronApi;
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> };
  };
  if (g.plElectron) cached = electronBridge(g.plElectron);
  else if (g.Capacitor?.isNativePlatform?.() && g.Capacitor.Plugins?.PlNative) cached = androidBridge(g.Capacitor.Plugins.PlNative as CapPlugin);
  else cached = webBridge();
  return cached;
}

/** For tests. */
export function setNative(b: NativeBridge | null) { cached = b; }
