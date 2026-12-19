/**
 * Local database: IndexedDB, with sensitive stores encrypted at rest (AES-256-GCM).
 *
 * The data key comes from the native vault (DPAPI on Windows, Android Keystore on Android) and is imported
 * as a non-extractable CryptoKey. Records in sensitive stores keep only id / timestamps / a few index fields
 * in clear; everything else is in `ct` (ciphertext) with its own random 96-bit IV.
 */

export type StoreName =
  | 'kv'
  | 'conversations'
  | 'messages'
  | 'reports'
  | 'memories'
  | 'journal'
  | 'moods'
  | 'goals'
  | 'observations'
  | 'docs'
  | 'pages'
  | 'chunks'
  | 'vectors'
  | 'flashcards'
  | 'concepts'
  | 'usage';

/** Stores whose content is encrypted. Library text (books you import) is not: it is not personal data. */
export const SENSITIVE: ReadonlySet<StoreName> = new Set(['conversations', 'messages', 'reports', 'memories', 'journal', 'moods', 'goals', 'observations', 'concepts']);

/** Fields kept in clear for indexing. */
const CLEAR_FIELDS = ['id', 'createdAt', 'updatedAt', 'conversationId', 'docId', 'scope', 'kind', 'ord', 'page'];

const INDEXES: Partial<Record<StoreName, string[]>> = {
  messages: ['conversationId'],
  pages: ['docId'],
  chunks: ['docId'],
  vectors: ['docId'],
  memories: ['scope'],
};

const DB_NAME = 'persona-lab';
const DB_VERSION = 1;
const ALL: StoreName[] = ['kv', 'conversations', 'messages', 'reports', 'memories', 'journal', 'moods', 'goals', 'observations', 'docs', 'pages', 'chunks', 'vectors', 'flashcards', 'concepts', 'usage'];

export interface Rec {
  id: string;
  createdAt?: number;
  updatedAt?: number;
  [k: string]: unknown;
}

let dbp: Promise<IDBDatabase> | null = null;
let key: CryptoKey | null = null;

export async function initDb(dataKey: Uint8Array, name = DB_NAME): Promise<void> {
  key = await crypto.subtle.importKey('raw', dataKey as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ALL) {
        if (db.objectStoreNames.contains(s)) continue;
        const os = db.createObjectStore(s, { keyPath: 'id' });
        for (const ix of INDEXES[s] ?? []) os.createIndex(ix, ix);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await dbp;
}

export function dbReady(): boolean {
  return dbp !== null && key !== null;
}

async function db(): Promise<IDBDatabase> {
  if (!dbp) throw new Error('database not initialised');
  return dbp;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

async function seal(store: StoreName, rec: Rec): Promise<Rec> {
  if (!SENSITIVE.has(store)) return rec;
  const clear: Rec = { id: rec.id };
  const secret: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) (CLEAR_FIELDS.includes(k) ? (clear as Record<string, unknown>) : secret)[k] = v;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key!, enc.encode(JSON.stringify(secret))));
  return { ...clear, iv, ct };
}

async function open<T extends Rec>(store: StoreName, raw: Rec | undefined): Promise<T | undefined> {
  if (!raw) return undefined;
  if (!SENSITIVE.has(store) || raw.ct == null || raw.iv == null) return raw as T;
  const { iv, ct, ...clear } = raw as Rec & { iv: ArrayLike<number>; ct: ArrayLike<number> };
  // copy into this realm's Uint8Array (IndexedDB structured clones can come from another realm)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(iv as ArrayLike<number>) }, key!, new Uint8Array(ct as ArrayLike<number>));
  return { ...clear, ...JSON.parse(dec.decode(pt)) } as T;
}

function tx<R>(d: IDBDatabase, stores: StoreName[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<R> | void): Promise<R | undefined> {
  return new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    const r = fn(t);
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function put<T extends Rec>(store: StoreName, rec: T): Promise<T> {
  const now = Date.now();
  const full = { ...rec, createdAt: rec.createdAt ?? now, updatedAt: now } as T;
  const sealed = await seal(store, full);
  await tx(await db(), [store], 'readwrite', (t) => t.objectStore(store).put(sealed));
  return full;
}

export async function putMany<T extends Rec>(store: StoreName, recs: T[]): Promise<void> {
  if (!recs.length) return;
  const now = Date.now();
  const sealed = await Promise.all(recs.map((r) => seal(store, { ...r, createdAt: r.createdAt ?? now, updatedAt: now })));
  await tx(await db(), [store], 'readwrite', (t) => { const os = t.objectStore(store); for (const s of sealed) os.put(s); });
}

export async function get<T extends Rec>(store: StoreName, id: string): Promise<T | undefined> {
  const raw = await tx<Rec>(await db(), [store], 'readonly', (t) => t.objectStore(store).get(id));
  return open<T>(store, raw);
}

export async function all<T extends Rec>(store: StoreName): Promise<T[]> {
  const raws = (await tx<Rec[]>(await db(), [store], 'readonly', (t) => t.objectStore(store).getAll())) ?? [];
  return (await Promise.all(raws.map((r) => open<T>(store, r)))) as T[];
}

export async function byIndex<T extends Rec>(store: StoreName, index: string, value: IDBValidKey): Promise<T[]> {
  const raws = (await tx<Rec[]>(await db(), [store], 'readonly', (t) => t.objectStore(store).index(index).getAll(value))) ?? [];
  return (await Promise.all(raws.map((r) => open<T>(store, r)))) as T[];
}

export async function del(store: StoreName, id: string): Promise<void> {
  await tx(await db(), [store], 'readwrite', (t) => t.objectStore(store).delete(id));
}

export async function delByIndex(store: StoreName, index: string, value: IDBValidKey): Promise<void> {
  const d = await db();
  const keys = (await tx<IDBValidKey[]>(d, [store], 'readonly', (t) => t.objectStore(store).index(index).getAllKeys(value))) ?? [];
  await tx(d, [store], 'readwrite', (t) => { const os = t.objectStore(store); for (const k of keys) os.delete(k); });
}

export async function clearStore(store: StoreName): Promise<void> {
  await tx(await db(), [store], 'readwrite', (t) => t.objectStore(store).clear());
}

export async function count(store: StoreName): Promise<number> {
  return (await tx<number>(await db(), [store], 'readonly', (t) => t.objectStore(store).count())) ?? 0;
}

/** Read the raw stored record (as on disk) — used by tests to prove encryption. */
export async function rawGet(store: StoreName, id: string): Promise<Rec | undefined> {
  return tx<Rec>(await db(), [store], 'readonly', (t) => t.objectStore(store).get(id));
}

export async function kvGet<T>(k: string): Promise<T | undefined> {
  return (await get<Rec & { v: T }>('kv', k))?.v;
}
export async function kvSet<T>(k: string, v: T): Promise<void> {
  await put('kv', { id: k, v });
}

/** Everything, decrypted, for the user's own export. Library vectors are left out (they can be rebuilt). */
export async function exportAll(): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const s of ALL) if (s !== 'vectors') out[s] = await all(s);
  return out;
}

export async function wipeAll(): Promise<void> {
  for (const s of ALL) await clearStore(s);
}

export const uid = () => crypto.randomUUID();
