/**
 * Text normalisation for Turkish–English retrieval.
 *
 * Folding: Turkish dotted/dotless I is handled before lower-casing (so "İ"→"i", "I"→"i" in both languages),
 * then diacritics are folded (ç ğ ö ş ü â î û → c g o s u a i u). Queries and documents are folded the same
 * way, so "düşünce", "dusunce" and "DÜŞÜNCE" all match.
 *
 * Stemming: prefix truncation to 6 characters for long tokens. This is a simple, language-independent
 * stemmer that works reasonably for agglutinative Turkish (düşüncelerimizi → dusunc) and acceptably for English
 * (regulation/regulate → regula). It is a pragmatic choice, not a linguistic analyser.
 */

const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u', é: 'e', è: 'e', ê: 'e', à: 'a', á: 'a', ó: 'o', ú: 'u', ñ: 'n' };

export function fold(s: string): string {
  return s
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/[çğıöşüâîûéèêàáóúñ]/g, (c) => FOLD[c] ?? c)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

const STOP = new Set(
  (
    // English
    'a an the and or but if then else of to in on at by for with from as is are was were be been being it its this that these those ' +
    'i you he she we they me him her us them my your his our their not no do does did have has had can could would should will may might ' +
    'than so such very just also about into over after before between through during what which who whom whose when where why how all any ' +
    'each few more most other some own same only too s t don there here out up down off again further once both ' +
    // Turkish (folded)
    've veya ile ama fakat ancak ki de da mi mu bu su o bir icin gibi kadar daha cok en ne neden nasil hangi her hic ise ya yani ' +
    'olan olarak oldu olur olmak olan diye sonra once ben sen biz siz onlar beni seni bizi sizi onu bana sana ona benim senin onun ' +
    'icinde uzerinde arasinda gore dolayi bile hem sadece yalnizca zaten artik henuz simdi sey seyi seyler var yok degil'
  ).split(/\s+/)
);

export function stem(tok: string): string {
  return tok.length > 6 ? tok.slice(0, 6) : tok;
}

export function tokenize(s: string): string[] {
  return fold(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

/** Turkish-correct upper case for UI labels (i → İ). */
export const upperTr = (s: string) => s.toLocaleUpperCase('tr-TR');
/** English upper case. */
export const upperEn = (s: string) => s.toLocaleUpperCase('en-US');

/** Clean extracted text: join hyphenated line breaks, collapse whitespace, keep paragraph breaks. */
export function cleanText(s: string): string {
  return s
    .replace(/\u00ad/g, '')
    .replace(/(\w)-\n(\w)/g, '$1$2')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Stable short hash (FNV-1a 32-bit, hex) for fingerprints. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Text fingerprint to spot the same book in another file format: hash of folded text sampled across the book. */
export function textFingerprint(fullText: string): string {
  const t = fold(fullText).replace(/[^a-z0-9]+/g, '');
  if (t.length < 2000) return fnv1a(t);
  const parts: string[] = [];
  for (let i = 1; i <= 8; i++) {
    const at = Math.floor((t.length * i) / 10);
    parts.push(t.slice(at, at + 400));
  }
  return parts.map(fnv1a).join('');
}

/** Rough share of matching sampled windows between two fingerprints (0..1). */
export function fingerprintSimilarity(a: string, b: string): number {
  if (a.length !== b.length || a.length < 64) return a === b ? 1 : 0;
  let same = 0;
  const n = a.length / 8;
  for (let i = 0; i < a.length; i += 8) if (a.slice(i, i + 8) === b.slice(i, i + 8)) same++;
  return same / n;
}
