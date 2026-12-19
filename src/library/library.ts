/**
 * Knowledge Library: import pipeline, duplicate detection, hybrid retrieval and cited answers.
 */
import { all, byIndex, del, delByIndex, get, put, putMany, uid, type Rec } from '../core/db';
import { ask, askJson, type ChatTurn } from '../core/ai';
import { settings } from '../core/settings';
import { Bm25, cosine, rrf } from './bm25';
import { chunkPages, type ChapterMark } from './chunk';
import { extract, type Format } from './ingest';
import { matchCatalog } from './catalog';
import { fingerprintSimilarity, sha256Hex, textFingerprint } from './text';
import { loadEmbedder } from './embed';

export interface DocRec extends Rec {
  title: string;
  author: string;
  format: Format;
  fileName: string;
  fileHash: string;
  fingerprint: string;
  catalogId: string | null;
  pageCount: number;
  hasPageLabels: boolean;
  chapters: ChapterMark[];
  chunkCount: number;
  needsOcr: number[];
  embedded: boolean;
  /** 'book' | 'paper' | 'notes' | 'article' | 'transcript' — the user's own classification */
  sourceType: string;
}

export interface PageRec extends Rec {
  docId: string;
  page: number;
  label: string | null;
  text: string;
}

export interface ChunkRec extends Rec {
  docId: string;
  ord: number;
  chapter: string | null;
  pageStart: string | null;
  pageEnd: string | null;
  pageIndex: number;
  text: string;
}

export interface VectorRec extends Rec {
  docId: string;
  v: Float32Array;
}

export type ImportResult =
  | { status: 'imported'; doc: DocRec }
  | { status: 'duplicate'; existing: DocRec; reason: 'same-file' | 'same-text' };

const docKey = (id: string) => id;

// ---- in-memory index ---------------------------------------------------------------------------------
let bm: Bm25 | null = null;
let chunkMap = new Map<string, ChunkRec>();
let vecs: { id: string; docId: string; v: Float32Array }[] | null = null;
let docsCache: Map<string, DocRec> | null = null;
const listeners = new Set<() => void>();

export function onLibraryChange(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
function changed() {
  bm = null;
  vecs = null;
  docsCache = null;
  listeners.forEach((f) => f());
}

export async function docs(): Promise<Map<string, DocRec>> {
  if (!docsCache) docsCache = new Map((await all<DocRec>('docs')).map((d) => [d.id, d]));
  return docsCache;
}

async function ensureIndex() {
  if (bm) return;
  const chunks = await all<ChunkRec>('chunks');
  chunkMap = new Map(chunks.map((c) => [c.id, c]));
  const b = new Bm25();
  b.add(chunks.map((c) => ({ id: c.id, text: (c.chapter ? c.chapter + '\n' : '') + c.text })));
  bm = b;
}

async function ensureVectors() {
  if (vecs) return vecs;
  vecs = (await all<VectorRec>('vectors')).map((r) => ({ id: r.id, docId: r.docId, v: r.v instanceof Float32Array ? r.v : new Float32Array(r.v as ArrayLike<number>) }));
  return vecs;
}

// ---- import ----------------------------------------------------------------------------------------------
export async function importFile(name: string, data: ArrayBuffer, opts: { sourceType?: string; force?: boolean; onProgress?: (p: number, stage: string) => void } = {}): Promise<ImportResult> {
  const fileHash = await sha256Hex(data);
  const existing = [...(await docs()).values()];
  const sameFile = existing.find((d) => d.fileHash === fileHash);
  if (sameFile && !opts.force) return { status: 'duplicate', existing: sameFile, reason: 'same-file' };
  opts.onProgress?.(0, 'extract');
  const ex = await extract(name, data, (p) => opts.onProgress?.(p * 0.7, 'extract'));
  const fullText = ex.pages.map((p) => p.text).join('\n');
  const fingerprint = textFingerprint(fullText);
  const sameText = existing.find((d) => fingerprintSimilarity(d.fingerprint, fingerprint) >= 0.75);
  if (sameText && !opts.force) return { status: 'duplicate', existing: sameText, reason: 'same-text' };
  opts.onProgress?.(0.75, 'chunk');
  const drafts = chunkPages(ex.pages, ex.chapters);
  const id = uid();
  const cat = matchCatalog(ex.title, ex.author);
  const doc: DocRec = {
    id: docKey(id),
    title: ex.title,
    author: ex.author,
    format: ex.format,
    fileName: name,
    fileHash,
    fingerprint,
    catalogId: cat?.id ?? null,
    pageCount: ex.pages.length,
    hasPageLabels: ex.hasPageLabels,
    chapters: ex.chapters,
    chunkCount: drafts.length,
    needsOcr: ex.needsOcr,
    embedded: false,
    sourceType: opts.sourceType ?? (ex.format === 'html' ? 'article' : 'book'),
  };
  await putMany<PageRec>('pages', ex.pages.map((p) => ({ id: `${id}:p${p.index}`, docId: id, page: p.index, label: p.label, text: p.text })));
  await putMany<ChunkRec>('chunks', drafts.map((c) => ({ id: `${id}:c${c.ord}`, docId: id, ...c })));
  await put('docs', doc);
  opts.onProgress?.(1, 'done');
  changed();
  return { status: 'imported', doc };
}

/** Save the original file too (only if the user asks), so the reader can render PDF pages / OCR later. */
export async function keepOriginal(docId: string, data: ArrayBuffer) {
  await put('kv', { id: `file:${docId}`, v: new Uint8Array(data) });
}
export async function originalOf(docId: string): Promise<ArrayBuffer | null> {
  const r = await get<Rec & { v: Uint8Array }>('kv', `file:${docId}`);
  return r ? (r.v.buffer.slice(r.v.byteOffset, r.v.byteOffset + r.v.byteLength) as ArrayBuffer) : null;
}

export async function updateDoc(doc: DocRec, patch: Partial<DocRec>) {
  await put('docs', { ...doc, ...patch });
  changed();
}

export async function deleteDoc(id: string) {
  await delByIndex('pages', 'docId', id);
  await delByIndex('chunks', 'docId', id);
  await delByIndex('vectors', 'docId', id);
  await del('kv', `file:${id}`);
  await del('docs', id);
  changed();
}

export async function pagesOf(docId: string): Promise<PageRec[]> {
  return (await byIndex<PageRec>('pages', 'docId', docId)).sort((a, b) => a.page - b.page);
}

/** Replace one page's text (after OCR) and re-chunk the document. */
export async function replacePageText(doc: DocRec, page: number, text: string) {
  const pages = await pagesOf(doc.id);
  const pg = pages.find((p) => p.page === page);
  if (!pg) return;
  pg.text = text;
  await put('pages', pg);
  await delByIndex('chunks', 'docId', doc.id);
  await delByIndex('vectors', 'docId', doc.id);
  const drafts = chunkPages(pages.map((p) => ({ index: p.page, label: p.label, text: p.text })), doc.chapters);
  await putMany<ChunkRec>('chunks', drafts.map((c) => ({ id: `${doc.id}:c${c.ord}`, docId: doc.id, ...c })));
  await put('docs', { ...doc, chunkCount: drafts.length, embedded: false, needsOcr: doc.needsOcr.filter((n) => n !== page) });
  changed();
}

/** Build on-device vectors for a document (semantic search). */
export async function embedDoc(docId: string, onProgress?: (p: number) => void) {
  const emb = await loadEmbedder();
  const chunks = (await byIndex<ChunkRec>('chunks', 'docId', docId)).sort((a, b) => a.ord - b.ord);
  const step = 32;
  for (let i = 0; i < chunks.length; i += step) {
    const part = chunks.slice(i, i + step);
    const v = await emb.embed(part.map((c) => (c.chapter ? c.chapter + '. ' : '') + c.text), 'passage');
    await putMany<VectorRec>('vectors', part.map((c, j) => ({ id: c.id, docId, v: v[j] })));
    onProgress?.(Math.min(1, (i + step) / chunks.length));
  }
  const d = (await docs()).get(docId);
  if (d) await put('docs', { ...d, embedded: true });
  changed();
}

// ---- retrieval ------------------------------------------------------------------------------------------
export interface Passage {
  n: number;
  chunk: ChunkRec;
  doc: DocRec;
  score: number;
}

export interface Retrieval {
  passages: Passage[];
  /** true when the library plausibly holds enough on the question */
  sufficient: boolean;
  method: ('keyword' | 'semantic' | 'translated' | 'reranked')[];
  queries: string[];
}

export function citeLabel(p: { doc: DocRec; chunk: ChunkRec }): string {
  const parts = [p.doc.title];
  if (p.doc.author) parts.push(p.doc.author);
  if (p.chunk.chapter) parts.push(p.chunk.chapter);
  if (p.doc.hasPageLabels && p.chunk.pageStart) parts.push(p.chunk.pageStart === p.chunk.pageEnd || !p.chunk.pageEnd ? `p. ${p.chunk.pageStart}` : `pp. ${p.chunk.pageStart}–${p.chunk.pageEnd}`);
  return parts.join(' · ');
}

export async function retrieve(query: string, opts: { k?: number; docIds?: string[]; allowAi?: boolean } = {}): Promise<Retrieval> {
  const k = opts.k ?? 8;
  await ensureIndex();
  const dmap = await docs();
  const filter = opts.docIds?.length ? (id: string) => opts.docIds!.includes(chunkMap.get(id)?.docId ?? '') : undefined;
  const method: Retrieval['method'] = ['keyword'];
  const queries = [query];
  const s = settings();
  if (opts.allowAi !== false && s.bilingualQueryExpansion) {
    try {
      const tr = await ask({
        kind: 'docs',
        purpose: 'query-translate',
        maxTokens: 120,
        temperature: 0,
        system: 'Translate the search query. If it is Turkish, translate to English; otherwise translate to Turkish. Reply with the translated query only, no quotes.',
        messages: [{ role: 'user', content: query }],
      });
      if (tr.trim() && tr.trim().toLowerCase() !== query.toLowerCase()) {
        queries.push(tr.trim());
        method.push('translated');
      }
    } catch { /* keyword search still works without AI */ }
  }
  const lists: { id: string }[][] = queries.map((q) => bm!.search(q, 40, filter));
  const coverage = Math.max(...queries.map((q) => bm!.coverage(q)));
  let maxCos = 0;
  const v = await ensureVectors();
  if (v.length) {
    try {
      const emb = await loadEmbedder();
      const [qv] = await emb.embed([query], 'query');
      const scored = v
        .filter((x) => !filter || filter(x.id))
        .map((x) => ({ id: x.id, score: cosine(qv, x.v) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 40);
      maxCos = scored[0]?.score ?? 0;
      lists.push(scored);
      method.push('semantic');
    } catch { /* model not available offline: keyword only */ }
  }
  let fused = rrf(lists).slice(0, 24);
  if (opts.allowAi !== false && s.aiRerank && fused.length > k) {
    try {
      const cands = fused.slice(0, 20).map((f, i) => `[${i}] ${chunkMap.get(f.id)?.text.slice(0, 600)}`).join('\n\n');
      const order = await askJson<number[]>({
        kind: 'docs',
        purpose: 'rerank',
        maxTokens: 200,
        system: 'You rank passages by how directly they help answer the question. Reply with a JSON array of passage numbers, most relevant first. Leave out irrelevant passages.',
        messages: [{ role: 'user', content: `Question: ${query}\n\nPassages:\n${cands}` }],
      });
      const top = fused.slice(0, 20);
      const re = order.filter((i) => Number.isInteger(i) && top[i]).map((i) => top[i]);
      if (re.length) {
        fused = re;
        method.push('reranked');
      }
    } catch { /* keep fused order */ }
  }
  const passages: Passage[] = [];
  for (const f of fused) {
    const c = chunkMap.get(f.id);
    const d = c ? dmap.get(c.docId) : undefined;
    if (c && d) passages.push({ n: passages.length + 1, chunk: c, doc: d, score: f.score });
    if (passages.length >= k) break;
  }
  const sufficient = passages.length > 0 && (coverage >= 0.5 || maxCos >= 0.82);
  return { passages, sufficient, method, queries };
}

export function sourcesBlock(passages: Passage[]): string {
  return passages.map((p) => `[S${p.n}] ${citeLabel(p)}\n${p.chunk.text}`).join('\n\n---\n\n');
}

export const LIBRARY_RULES = `Library rules:
- The [S#] blocks are passages retrieved from the user's own library. Cite them inline as [S1], [S2] right after the claim they support.
- Only cite a source for what it actually says. Never invent book titles, authors, chapters, page numbers or quotes.
- Keep library-based statements apart from general knowledge. Put anything not supported by the passages under a final heading "General knowledge (not from your library)" / "Genel bilgi (kütüphanenden değil)".
- If the passages do not contain enough to answer, say so plainly first, then give a short general answer clearly labelled as general knowledge.
- Quote at most one short phrase (under 15 words) per source; otherwise paraphrase.`;

export interface LibraryAnswer {
  text: string;
  retrieval: Retrieval;
}

export async function answerFromLibrary(question: string, history: ChatTurn[], lang: 'tr' | 'en', opts: { docIds?: string[]; compare?: boolean; onText?: (t: string) => void; signal?: AbortSignal } = {}): Promise<LibraryAnswer> {
  const retrieval = await retrieve(question, { k: opts.compare ? 12 : 8, docIds: opts.docIds });
  const sys = [
    `You are the research assistant of Persona Lab, answering from the user's uploaded library. Answer in ${lang === 'tr' ? 'natural, contemporary Turkish' : 'English'}.`,
    LIBRARY_RULES,
    opts.compare ? 'Task: compare how the different books treat the question. Organise by point of agreement and difference, citing each book.' : '',
    'Distinguish established evidence, clinical hypotheses, theoretical perspectives and popular psychology when it matters.',
    retrieval.sufficient ? '' : 'Note: retrieval found little that matches; check carefully whether the passages really answer the question.',
    retrieval.passages.length ? `Retrieved passages:\n\n${sourcesBlock(retrieval.passages)}` : 'No passages were retrieved from the library.',
  ].filter(Boolean).join('\n\n');
  const r = await (await import('../core/ai')).stream({
    kind: 'docs',
    purpose: 'library',
    maxTokens: 2500,
    system: sys,
    messages: [...history.slice(-6), { role: 'user', content: question }],
    onText: (_d, full) => opts.onText?.(full),
    signal: opts.signal,
  });
  return { text: r.text, retrieval };
}

/** Split an answer into text and [S#] citation markers for rendering. */
export function parseCitations(text: string): ({ t: 'text'; v: string } | { t: 'cite'; n: number })[] {
  const out: ({ t: 'text'; v: string } | { t: 'cite'; n: number })[] = [];
  const re = /\[S(\d{1,2})\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    out.push({ t: 'cite', n: Number(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}
