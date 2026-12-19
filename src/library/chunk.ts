/**
 * Semantic chunking.
 *
 * Input: the document as a list of pages (with their real page labels, when the format has pages) and an
 * optional chapter map. Output: passages of roughly 600–1400 characters built from whole paragraphs, never
 * crossing a chapter boundary, each carrying the first and last page it spans. Long paragraphs are split at
 * sentence ends. One sentence of overlap is carried into the next chunk to keep context across the cut.
 */

export interface PageText {
  /** 1-based physical index in the file */
  index: number;
  /** printed page label when the PDF provides one ("xii", "37"); else the index as text; null for formats without pages */
  label: string | null;
  text: string;
}

export interface ChapterMark {
  title: string;
  /** physical page index where it starts */
  startIndex: number;
}

export interface ChunkDraft {
  ord: number;
  chapter: string | null;
  pageStart: string | null;
  pageEnd: string | null;
  pageIndex: number;
  text: string;
}

export const TARGET = 1000;
export const MAX = 1400;
export const MIN = 300;

export function chapterAt(chapters: ChapterMark[], pageIndex: number): string | null {
  let cur: string | null = null;
  for (const c of chapters) if (c.startIndex <= pageIndex) cur = c.title;
  return cur;
}

export function splitSentences(p: string): string[] {
  const parts = p.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*\s*|$)/g) ?? [p];
  return parts.map((s) => s.trim()).filter(Boolean);
}

export function chunkPages(pages: PageText[], chapters: ChapterMark[] = []): ChunkDraft[] {
  const sorted = [...chapters].sort((a, b) => a.startIndex - b.startIndex);
  const out: ChunkDraft[] = [];
  let buf: string[] = [];
  let len = 0;
  let curChapter: string | null | undefined;
  let startPage: PageText | null = null;
  let lastPage: PageText | null = null;

  const flush = (carry: boolean) => {
    if (!buf.length || !startPage || !lastPage) return;
    const text = buf.join('\n').trim();
    if (text) {
      out.push({ ord: out.length, chapter: curChapter ?? null, pageStart: startPage.label, pageEnd: lastPage.label, pageIndex: startPage.index, text });
    }
    const last = carry ? splitSentences(buf[buf.length - 1]).slice(-1)[0] : undefined;
    buf = last && last.length < 300 ? [last] : [];
    len = buf.reduce((a, b) => a + b.length, 0);
    startPage = buf.length ? lastPage : null;
  };

  for (const pg of pages) {
    const ch = chapterAt(sorted, pg.index);
    if (curChapter !== undefined && ch !== curChapter) {
      flush(false);
      buf = [];
      len = 0;
      startPage = null;
    }
    curChapter = ch;
    const paras = pg.text.split(/\n{2,}|\n(?=[A-ZÇĞİÖŞÜ•\-–\d])/).map((p) => p.replace(/\n/g, ' ').trim()).filter(Boolean);
    for (const para of paras) {
      const pieces = para.length > MAX ? packSentences(splitSentences(para)) : [para];
      for (const piece of pieces) {
        if (!startPage) startPage = pg;
        if (len + piece.length > MAX && len >= MIN) flush(true);
        if (!startPage) startPage = pg;
        buf.push(piece);
        len += piece.length;
        lastPage = pg;
        if (len >= TARGET) flush(true);
      }
    }
  }
  // final: if the tail is tiny, merge it into the previous chunk of the same chapter
  if (buf.length && startPage && lastPage) {
    const text = buf.join('\n').trim();
    const prev = out[out.length - 1];
    if (prev && text.length < MIN && prev.chapter === (curChapter ?? null) && !prev.text.endsWith(text)) {
      prev.text += '\n' + text;
      prev.pageEnd = (lastPage as PageText).label;
    } else if (text && !(prev && prev.text.endsWith(text))) {
      out.push({ ord: out.length, chapter: curChapter ?? null, pageStart: (startPage as PageText).label, pageEnd: (lastPage as PageText).label, pageIndex: (startPage as PageText).index, text });
    }
  }
  return out;
}

function packSentences(sents: string[]): string[] {
  const out: string[] = [];
  let cur = '';
  for (const s of sents) {
    if (cur && cur.length + s.length + 1 > TARGET) {
      out.push(cur);
      cur = s;
    } else cur = cur ? cur + ' ' + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

/** Heuristic chapter detection for files without an outline: lines like "Chapter 3", "BÖLÜM 2", "Part One". */
export function detectChapters(pages: PageText[]): ChapterMark[] {
  const re = /^\s*((chapter|bölüm|bolum|kısım|part|ünite|unit)\s+([0-9ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|bir|iki|üç|dört|beş)\b.{0,80})$/im;
  const out: ChapterMark[] = [];
  for (const p of pages) {
    const head = p.text.split('\n').slice(0, 4).join('\n');
    const m = head.match(re);
    if (m) out.push({ title: m[1].trim().replace(/\s+/g, ' '), startIndex: p.index });
  }
  return out;
}
