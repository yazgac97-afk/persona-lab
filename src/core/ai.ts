/**
 * Claude client (provider-independent call sites go through here).
 * Streaming over the native bridge, usage accounting, monthly limit, model discovery.
 * Model ids are never hard-coded: they come from GET /v1/models.
 */
import { native } from '../platform/native';
import { all, put, uid, kvGet, kvSet, type Rec } from './db';
import { settings } from './settings';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}
export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

export interface ModelInfo {
  id: string;
  display_name: string;
  line?: string | null;
  created_at?: string;
  lifecycle?: string;
}

export class AiError extends Error {
  constructor(public code: 'no_key' | 'limit' | 'http' | 'network' | 'aborted' | 'parse', message: string, public status = 0) {
    super(message);
  }
}

// ---- SSE ---------------------------------------------------------------------------------------------
/** Incremental parser for server-sent events. Feed raw text; get complete `data:` payloads back. */
export class SseParser {
  private buf = '';
  feed(text: string): string[] {
    this.buf += text.replace(/\r\n/g, '\n');
    const out: string[] = [];
    let i: number;
    while ((i = this.buf.indexOf('\n\n')) >= 0) {
      const block = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (data) out.push(data);
    }
    return out;
  }
}

export interface StreamResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  stopReason: string | null;
  model: string;
}

// ---- models ------------------------------------------------------------------------------------------
let modelCache: ModelInfo[] | null = null;
export async function listModels(force = false): Promise<ModelInfo[]> {
  if (modelCache && !force) return modelCache;
  const r = await native().request({ provider: 'anthropic', method: 'GET', path: '/v1/models?limit=100' });
  if (r.status === 401) throw new AiError('no_key', 'API key missing or invalid', 401);
  if (r.status < 200 || r.status >= 300) throw new AiError('http', errorText(r.body), r.status);
  const j = JSON.parse(r.body) as { data: ModelInfo[] };
  modelCache = j.data.filter((m) => m.lifecycle !== 'retired');
  await kvSet('models', modelCache);
  return modelCache;
}

/** Pick a default: newest active model of the "sonnet" line (API lists newest first), else the first one. */
export function pickDefault(models: ModelInfo[]): string {
  const active = models.filter((m) => m.lifecycle !== 'deprecated');
  const pool = active.length ? active : models;
  return (pool.find((m) => m.line === 'sonnet') ?? pool[0])?.id ?? '';
}

export async function resolveModel(kind: 'chat' | 'docs'): Promise<string> {
  const s = settings();
  const chosen = kind === 'docs' ? s.modelDocs || s.modelChat : s.modelChat;
  if (chosen) return chosen;
  const cached = modelCache ?? (await kvGet<ModelInfo[]>('models')) ?? null;
  const models = cached && cached.length ? cached : await listModels();
  modelCache = models;
  const m = pickDefault(models);
  if (!m) throw new AiError('http', 'No models available for this API key');
  return m;
}

// ---- usage & limits ----------------------------------------------------------------------------------
export interface UsageRec extends Rec {
  id: string;
  createdAt?: number;
  model: string;
  inputTokens: number;
  outputTokens: number;
  purpose: string;
}

export function monthKey(t = Date.now()): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function costUsd(inTok: number, outTok: number, s = settings()): number {
  return (inTok / 1e6) * s.priceInPerMTok + (outTok / 1e6) * s.priceOutPerMTok;
}

export async function monthUsage(t = Date.now()) {
  const mk = monthKey(t);
  const rows = (await all<UsageRec>('usage')).filter((u) => monthKey(u.createdAt ?? 0) === mk);
  const inputTokens = rows.reduce((a, u) => a + u.inputTokens, 0);
  const outputTokens = rows.reduce((a, u) => a + u.outputTokens, 0);
  return { inputTokens, outputTokens, requests: rows.length, usd: costUsd(inputTokens, outputTokens) };
}

async function checkLimit() {
  const s = settings();
  if (!s.monthlyLimitUsd || (!s.priceInPerMTok && !s.priceOutPerMTok)) return;
  const u = await monthUsage();
  if (u.usd >= s.monthlyLimitUsd) throw new AiError('limit', `Monthly limit reached ($${u.usd.toFixed(2)} of $${s.monthlyLimitUsd})`);
}

async function record(model: string, inputTokens: number, outputTokens: number, purpose: string) {
  await put<UsageRec>('usage', { id: uid(), model, inputTokens, outputTokens, purpose });
}

function errorText(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: { message?: string } };
    return j.error?.message ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300) || 'request failed';
  }
}

// ---- messages ----------------------------------------------------------------------------------------
export interface AskOptions {
  system: string;
  messages: ChatTurn[];
  kind?: 'chat' | 'docs';
  maxTokens?: number;
  temperature?: number;
  purpose?: string;
  onText?: (delta: string, full: string) => void;
  signal?: AbortSignal;
}

export async function stream(o: AskOptions): Promise<StreamResult> {
  const st = await native().secretStatus('anthropic');
  if (!st.present) throw new AiError('no_key', 'No Anthropic API key');
  await checkLimit();
  const model = await resolveModel(o.kind ?? 'chat');
  const body = JSON.stringify({
    model,
    max_tokens: o.maxTokens ?? 2048,
    system: o.system,
    messages: o.messages,
    stream: true,
    ...(o.temperature !== undefined ? { temperature: o.temperature } : {}),
  });
  const parser = new SseParser();
  const res: StreamResult = { text: '', inputTokens: 0, outputTokens: 0, stopReason: null, model };
  let streamError = '';
  const onChunk = (raw: string) => {
    for (const data of parser.feed(raw)) {
      let ev: { type: string; delta?: { type?: string; text?: string; stop_reason?: string }; message?: { usage?: { input_tokens?: number; output_tokens?: number } }; usage?: { output_tokens?: number; input_tokens?: number }; error?: { message?: string } };
      try { ev = JSON.parse(data); } catch { continue; }
      if (ev.type === 'message_start') {
        res.inputTokens = ev.message?.usage?.input_tokens ?? 0;
        res.outputTokens = ev.message?.usage?.output_tokens ?? 0;
      } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
        res.text += ev.delta.text;
        o.onText?.(ev.delta.text, res.text);
      } else if (ev.type === 'message_delta') {
        if (ev.usage?.output_tokens !== undefined) res.outputTokens = ev.usage.output_tokens; // cumulative
        if (ev.usage?.input_tokens) res.inputTokens = ev.usage.input_tokens;
        res.stopReason = ev.delta?.stop_reason ?? res.stopReason;
      } else if (ev.type === 'error') {
        streamError = ev.error?.message ?? 'stream error';
      }
    }
  };
  let r;
  try {
    r = await native().request({ provider: 'anthropic', method: 'POST', path: '/v1/messages', body, stream: true }, onChunk, o.signal);
  } catch (e) {
    if (o.signal?.aborted) throw new AiError('aborted', 'aborted');
    throw new AiError('network', String((e as Error).message ?? e));
  }
  if (r.status === 499 || o.signal?.aborted) {
    await record(model, res.inputTokens, res.outputTokens, o.purpose ?? 'chat');
    throw new AiError('aborted', 'aborted');
  }
  if (r.status === 401) throw new AiError('no_key', errorText(r.body), 401);
  if (r.status === 0) throw new AiError('network', errorText(r.body));
  if (r.status < 200 || r.status >= 300) throw new AiError('http', errorText(r.body), r.status);
  await record(model, res.inputTokens, res.outputTokens, o.purpose ?? 'chat');
  if (streamError) throw new AiError('http', streamError);
  return res;
}

/** Non-streaming convenience: returns the full text. */
export async function ask(o: AskOptions): Promise<string> {
  return (await stream(o)).text;
}

/** Ask for JSON; tolerant of code fences and surrounding prose. */
export async function askJson<T>(o: AskOptions): Promise<T> {
  const text = await ask({ ...o, temperature: o.temperature ?? 0.2 });
  return parseJsonLoose<T>(text);
}

export function parseJsonLoose<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const s = fenced ? fenced[1] : text;
  const start = s.search(/[[{]/);
  if (start < 0) throw new AiError('parse', 'no JSON in answer');
  const open = s[start];
  const close = open === '{' ? '}' : ']';
  const end = s.lastIndexOf(close);
  try {
    return JSON.parse(s.slice(start, end + 1)) as T;
  } catch {
    throw new AiError('parse', 'could not read JSON in answer');
  }
}

/** One tiny request to check the key and model. */
export async function testKey(): Promise<{ ok: true; model: string } | { ok: false; error: string }> {
  try {
    const models = await listModels(true);
    const model = settings().modelChat || pickDefault(models);
    const r = await native().request({ provider: 'anthropic', method: 'POST', path: '/v1/messages', body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: 'user', content: 'ping' }] }) });
    if (r.status >= 200 && r.status < 300) return { ok: true, model };
    return { ok: false, error: `${r.status}: ${errorText(r.body)}` };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
