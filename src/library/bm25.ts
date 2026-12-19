/** Okapi BM25 over library chunks (k1 = 1.2, b = 0.75). In memory; rebuilt when the library changes. */
import { tokenize } from './text';

export interface IndexedDoc {
  id: string;
  text: string;
}

export class Bm25 {
  private df = new Map<string, number>();
  private tf: Map<string, number>[] = [];
  private len: number[] = [];
  private ids: string[] = [];
  private avg = 0;
  constructor(private k1 = 1.2, private b = 0.75) {}

  get size() {
    return this.ids.length;
  }

  add(docs: IndexedDoc[]) {
    for (const d of docs) {
      const toks = tokenize(d.text);
      const m = new Map<string, number>();
      for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.tf.push(m);
      this.len.push(toks.length);
      this.ids.push(d.id);
    }
    this.avg = this.len.reduce((a, b) => a + b, 0) / Math.max(1, this.len.length);
  }

  idf(term: string): number {
    const n = this.ids.length;
    const df = this.df.get(term) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  search(query: string, k = 20, filter?: (id: string) => boolean): { id: string; score: number }[] {
    const q = [...new Set(tokenize(query))];
    if (!q.length) return [];
    const scores: { id: string; score: number }[] = [];
    for (let i = 0; i < this.ids.length; i++) {
      if (filter && !filter(this.ids[i])) continue;
      const tf = this.tf[i];
      let s = 0;
      for (const t of q) {
        const f = tf.get(t);
        if (!f) continue;
        s += this.idf(t) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.len[i]) / (this.avg || 1))));
      }
      if (s > 0) scores.push({ id: this.ids[i], score: s });
    }
    return scores.sort((a, b) => b.score - a.score).slice(0, k);
  }

  /** Share of distinct query terms that occur in the corpus at all (0..1): a coverage signal. */
  coverage(query: string): number {
    const q = [...new Set(tokenize(query))];
    if (!q.length) return 0;
    return q.filter((t) => this.df.has(t)).length / q.length;
  }
}

/** Reciprocal Rank Fusion of several ranked lists (k = 60). */
export function rrf(lists: { id: string }[][], k = 60): { id: string; score: number }[] {
  const m = new Map<string, number>();
  for (const list of lists) list.forEach((r, i) => m.set(r.id, (m.get(r.id) ?? 0) + 1 / (k + i + 1)));
  return [...m.entries()].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
