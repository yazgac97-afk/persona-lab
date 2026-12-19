/**
 * On-device embeddings (no OpenAI key needed): transformers.js running a multilingual E5 model in ONNX.
 * The model (~120 MB, quantised) is downloaded once from Hugging Face the first time the user turns on
 * semantic search, then cached by the browser engine. Until then, retrieval is keyword-only (BM25).
 *
 * E5 expects "query: " / "passage: " prefixes. Vectors are mean-pooled and L2-normalised.
 */
export const EMBED_MODEL = 'Xenova/multilingual-e5-small';
export const EMBED_DIM = 384;

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array; dims: number[] }>;

export interface Embedder {
  embed(texts: string[], kind: 'query' | 'passage'): Promise<Float32Array[]>;
}

let loader: Promise<Extractor> | null = null;
let override: Embedder | null = null;

export function setEmbedder(e: Embedder | null) {
  override = e;
}

export async function loadEmbedder(onProgress?: (pct: number, file?: string) => void): Promise<Embedder> {
  if (override) return override;
  if (!loader) {
    loader = (async () => {
      const tf = await import('@huggingface/transformers');
      tf.env.allowLocalModels = false;
      const ex = await tf.pipeline('feature-extraction', EMBED_MODEL, {
        dtype: 'q8',
        progress_callback: (p: { status?: string; progress?: number; file?: string }) => {
          if (p.status === 'progress' && typeof p.progress === 'number') onProgress?.(p.progress, p.file);
        },
      });
      return ex as unknown as Extractor;
    })();
    loader.catch(() => { loader = null; });
  }
  const ex = await loader;
  return {
    async embed(texts, kind) {
      const out: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += 16) {
        const batch = texts.slice(i, i + 16).map((t) => `${kind}: ${t.slice(0, 2000)}`);
        const r = await ex(batch, { pooling: 'mean', normalize: true });
        const dim = r.dims[r.dims.length - 1];
        for (let j = 0; j < batch.length; j++) out.push(new Float32Array(r.data.slice(j * dim, (j + 1) * dim)));
        await new Promise((res) => setTimeout(res, 0));
      }
      return out;
    },
  };
}

export function embedderLoaded(): boolean {
  return !!override || !!loader;
}
