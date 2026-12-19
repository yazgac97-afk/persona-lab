/**
 * Persona Lab — Windows desktop shell (Electron).
 *
 * Security model
 *  - API keys are encrypted with Electron safeStorage (Windows DPAPI, tied to the Windows user) and
 *    stored in %APPDATA%/Persona Lab/vault.json. They are decrypted only in this main process.
 *  - Provider requests (Anthropic, ElevenLabs) are made here; the renderer sends the request body and
 *    receives the response stream. Only an allowlist of endpoints can be reached.
 *  - Renderer: contextIsolation + sandbox, no Node, a tiny preload API, navigation locked to the app.
 *  - A random 32-byte data key (also DPAPI-protected) encrypts the local database in the renderer.
 */
const { app, BrowserWindow, ipcMain, safeStorage, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const APP_ROOT = path.join(__dirname, '..', 'dist');
const INDEX = path.join(APP_ROOT, 'index.html');

const ALLOWED = {
  anthropic: { base: 'https://api.anthropic.com', paths: [/^\/v1\/messages$/, /^\/v1\/models(\?[\w=&%.-]*)?$/] },
  elevenlabs: { base: 'https://api.elevenlabs.io', paths: [/^\/v1\/voices$/, /^\/v1\/user$/, /^\/v1\/models$/] },
};
const SECRET_NAMES = new Set(['anthropic', 'elevenlabs']);

// ---- vault ---------------------------------------------------------------------------------------
const vaultFile = () => path.join(app.getPath('userData'), 'vault.json');
function readVault() {
  try { return JSON.parse(fs.readFileSync(vaultFile(), 'utf8')); } catch { return {}; }
}
function writeVault(v) {
  fs.mkdirSync(path.dirname(vaultFile()), { recursive: true });
  fs.writeFileSync(vaultFile(), JSON.stringify(v), { mode: 0o600 });
}
function encrypt(text) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('OS encryption is not available');
  return safeStorage.encryptString(text).toString('base64');
}
function decrypt(b64) {
  return safeStorage.decryptString(Buffer.from(b64, 'base64'));
}
function getSecret(name) {
  const v = readVault();
  if (!v.secrets || !v.secrets[name]) return '';
  try { return decrypt(v.secrets[name]); } catch { return ''; }
}

ipcMain.handle('vault:set', (_e, { name, value }) => {
  if (!SECRET_NAMES.has(name) || typeof value !== 'string' || !value.trim()) throw new Error('bad secret');
  const v = readVault();
  v.secrets = v.secrets || {};
  v.secrets[name] = encrypt(value.trim());
  writeVault(v);
  return true;
});
ipcMain.handle('vault:delete', (_e, { name }) => {
  const v = readVault();
  if (v.secrets) delete v.secrets[name];
  writeVault(v);
  return true;
});
ipcMain.handle('vault:status', (_e, { name }) => {
  const s = getSecret(name);
  return s ? { present: true, tail: s.slice(-4) } : { present: false };
});
ipcMain.handle('vault:dataKey', () => {
  const v = readVault();
  if (v.dataKey) {
    try { return decrypt(v.dataKey); } catch { /* fall through: unreadable (other Windows user) */ }
  }
  const key = crypto.randomBytes(32).toString('base64');
  v.dataKey = encrypt(key);
  writeVault(v);
  return key;
});

// ---- provider requests -----------------------------------------------------------------------------
const inflight = new Map();
ipcMain.handle('net:abort', (_e, { id }) => { inflight.get(id)?.abort(); return true; });
ipcMain.handle('net:request', async (e, req) => {
  const a = ALLOWED[req.provider];
  if (!a || !a.paths.some((r) => r.test(req.path)) || !['GET', 'POST'].includes(req.method)) {
    return { status: 400, body: JSON.stringify({ error: { message: 'endpoint not allowed' } }) };
  }
  const key = getSecret(req.provider);
  if (!key) return { status: 401, body: JSON.stringify({ error: { message: 'no API key' } }) };
  const headers = { 'content-type': 'application/json' };
  if (req.provider === 'anthropic') Object.assign(headers, { 'x-api-key': key, 'anthropic-version': '2023-06-01' });
  else headers['xi-api-key'] = key;
  const ctrl = new AbortController();
  inflight.set(req.id, ctrl);
  try {
    const r = await fetch(a.base + req.path, { method: req.method, headers, body: req.method === 'POST' ? req.body : undefined, signal: ctrl.signal });
    if (!req.stream || !r.body || !r.ok) return { status: r.status, body: await r.text() };
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!e.sender.isDestroyed()) e.sender.send('net:chunk', { id: req.id, data: dec.decode(value, { stream: true }) });
    }
    return { status: r.status, body: '' };
  } catch (err) {
    if (ctrl.signal.aborted) return { status: 499, body: JSON.stringify({ error: { message: 'aborted' } }) };
    return { status: 0, body: JSON.stringify({ error: { message: String(err && err.message || err) } }) };
  } finally {
    inflight.delete(req.id);
  }
});

// ---- window ------------------------------------------------------------------------------------------
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if ([b.width, b.height].every((n) => Number.isFinite(n) && n >= 400 && n <= 10000)) return b;
  } catch { /* defaults */ }
  return { width: 1440, height: 920 };
}
function saveBounds(win) {
  try { fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* */ }
}
const isExternalHttp = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:'; } catch { return false; } };
const fold = (p) => { const n = path.normalize(p).replace(/^[\\/](?=[A-Za-z]:)/, ''); return process.platform === 'win32' ? n.toLowerCase() : n; };
const isAppFile = (u) => { try { const x = new URL(u); return x.protocol === 'file:' && fold(decodeURIComponent(x.pathname)).startsWith(fold(APP_ROOT)); } catch { return false; } };

function createWindow() {
  const b = loadBounds();
  const win = new BrowserWindow({
    width: b.width, height: b.height,
    ...(Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: b.x, y: b.y } : {}),
    minWidth: 400, minHeight: 500,
    backgroundColor: '#0E1013',
    title: 'Persona Lab',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, spellcheck: true,
    },
  });
  if (b.maximized) win.maximize();
  win.loadFile(INDEX);
  win.webContents.setWindowOpenHandler(({ url }) => { if (isExternalHttp(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (isAppFile(url)) return; e.preventDefault(); if (isExternalHttp(url)) shell.openExternal(url); });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.on('close', () => saveBounds(win));
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(() => {
    // Microphone is allowed (voice features); everything else is denied.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'clipboard-sanitized-write'));
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
