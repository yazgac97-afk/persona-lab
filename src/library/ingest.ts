/**
 * Document extraction: PDF, EPUB, DOCX, TXT/MD, HTML.
 * Produces pages (with real printed page labels where the format has them), chapters and metadata.
 * Nothing here invents page numbers: EPUB / DOCX / HTML / TXT have no fixed pages, so their label is null and
 * citations fall back to chapter / section.
 */
import JSZip from 'jszip';
import { cleanText } from './text';
import type { ChapterMark, PageText } from './chunk';
import { detectChapters } from './chunk';

export type Format = 'pdf' | 'epub' | 'docx' | 'txt' | 'html';

export interface Extracted {
  format: Format;
  title: string;
  author: string;
  pages: PageText[];
  chapters: ChapterMark[];
  /** physical page indexes with (almost) no text layer — candidates for OCR */
  needsOcr: number[];
  hasPageLabels: boolean;
}

export function formatOf(name: string): Format | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'epub') return 'epub';
  if (ext === 'docx') return 'docx';
  if (ext === 'txt' || ext === 'md' || ext === 'srt' || ext === 'vtt') return 'txt';
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'html';
  return null;
}

const stripExt = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();

export async function extract(name: string, data: ArrayBuffer, onProgress?: (p: number) => void): Promise<Extracted> {
  const f = formatOf(name);
  if (!f) throw new Error('unsupported format');
  if (f === 'pdf') return extractPdf(name, data, onProgress);
  if (f === 'epub') return extractEpub(name, data);
  if (f === 'docx') return extractDocx(name, data);
  const text = new TextDecoder('utf-8').decode(data);
  if (f === 'html') return extractHtml(name, text);
  return extractTxt(name, text);
}

// ---- PDF ---------------------------------------------------------------------------------------------
type PdfJs = typeof import('pdfjs-dist');
let pdfjsP: Promise<PdfJs> | null = null;
export function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsP) {
    pdfjsP = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      return pdfjs;
    })();
  }
  return pdfjsP;
}

interface TextItemLike { str: string; hasEOL?: boolean; transform?: number[]; height?: number }

/** Join pdf.js text items into lines and paragraphs (a vertical gap > 1.6 line heights starts a paragraph). */
export function itemsToText(items: TextItemLike[]): string {
  let out = '';
  let lastY: number | null = null;
  let lineH = 0;
  for (const it of items) {
    const y = it.transform ? it.transform[5] : null;
    const h = it.height || (it.transform ? Math.abs(it.transform[3]) : 0);
    if (h) lineH = lineH ? lineH * 0.8 + h * 0.2 : h;
    if (y !== null && lastY !== null && lineH && Math.abs(lastY - y) > lineH * 1.6 && !out.endsWith('\n\n')) out = out.replace(/\n?$/, '\n\n');
    out += it.str;
    if (it.hasEOL) out += '\n';
    if (y !== null) lastY = y;
  }
  return out;
}

async function extractPdf(name: string, data: ArrayBuffer, onProgress?: (p: number) => void): Promise<Extracted> {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
  let title = '';
  let author = '';
  try {
    const md = await doc.getMetadata();
    const info = md.info as { Title?: string; Author?: string };
    title = (info.Title ?? '').trim();
    author = (info.Author ?? '').trim();
  } catch { /* no metadata */ }
  let labels: string[] | null = null;
  try { labels = await doc.getPageLabels(); } catch { labels = null; }
  const pages: PageText[] = [];
  const needsOcr: number[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const text = cleanText(itemsToText(tc.items as TextItemLike[]));
    if (text.replace(/\s/g, '').length < 25) needsOcr.push(i);
    pages.push({ index: i, label: labels?.[i - 1] || String(i), text });
    page.cleanup();
    if (i % 10 === 0) onProgress?.(i / doc.numPages);
  }
  let chapters: ChapterMark[] = [];
  try {
    const outline = await doc.getOutline();
    if (outline?.length) {
      for (const item of outline) {
        let dest = item.dest as unknown;
        if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) {
          const idx = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]);
          chapters.push({ title: item.title.trim(), startIndex: idx + 1 });
        }
      }
    }
  } catch { chapters = []; }
  if (!chapters.length) chapters = detectChapters(pages);
  await doc.destroy();
  return { format: 'pdf', title: title || stripExt(name), author, pages, chapters, needsOcr, hasPageLabels: true };
}

/** Render one PDF page as a JPEG (for OCR with Claude vision). Browser only. */
export async function renderPdfPage(data: ArrayBuffer, pageIndex: number, scale = 2): Promise<string> {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
  const page = await doc.getPage(pageIndex);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
  const url = canvas.toDataURL('image/jpeg', 0.85);
  await doc.destroy();
  return url.split(',')[1];
}

// ---- XML helpers --------------------------------------------------------------------------------------
const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE', 'TR', 'SECTION', 'ARTICLE', 'BR', 'DT', 'DD', 'FIGCAPTION']);

/** Visible text of an HTML/XHTML element with paragraph breaks between block elements. */
export function htmlText(root: Element): string {
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) { parts.push(n.nodeValue ?? ''); return; }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NAV' || tag === 'NOSCRIPT' || tag === 'HEAD') return;
    const block = BLOCK.has(tag);
    if (block) parts.push('\n\n');
    el.childNodes.forEach(walk);
    if (block) parts.push('\n\n');
  };
  walk(root);
  return cleanText(parts.join('').replace(/[ \t]*\n[ \t]*/g, '\n'));
}

const parseXml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const parseHtml = (s: string) => new DOMParser().parseFromString(s, 'text/html');

function resolvePath(base: string, rel: string): string {
  const parts = (base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '').concat(rel).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return decodeURIComponent(out.join('/'));
}

// ---- EPUB --------------------------------------------------------------------------------------------
async function extractEpub(name: string, data: ArrayBuffer): Promise<Extracted> {
  const zip = await JSZip.loadAsync(data);
  const container = parseXml(await zip.file('META-INF/container.xml')!.async('string'));
  const opfPath = container.getElementsByTagName('rootfile')[0]?.getAttribute('full-path') ?? '';
  const opf = parseXml(await zip.file(opfPath)!.async('string'));
  const dc = (tag: string) => opf.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim() ?? '';
  const title = dc('title');
  const author = [...opf.getElementsByTagNameNS('*', 'creator')].map((e) => e.textContent?.trim()).filter(Boolean).join(', ');
  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const it of opf.getElementsByTagNameNS('*', 'item')) manifest.set(it.getAttribute('id') ?? '', { href: it.getAttribute('href') ?? '', type: it.getAttribute('media-type') ?? '', props: it.getAttribute('properties') ?? '' });
  const spine = [...opf.getElementsByTagNameNS('*', 'itemref')].map((r) => manifest.get(r.getAttribute('idref') ?? '')).filter((x): x is { href: string; type: string; props: string } => !!x);

  // table of contents: EPUB3 nav, else EPUB2 NCX
  const tocTitles = new Map<string, string>();
  const navItem = [...manifest.values()].find((m) => m.props.split(/\s+/).includes('nav'));
  if (navItem) {
    const navPath = resolvePath(opfPath, navItem.href);
    const nav = parseHtml((await zip.file(navPath)?.async('string')) ?? '');
    for (const a of nav.querySelectorAll('nav a[href]')) {
      const href = resolvePath(navPath, (a.getAttribute('href') ?? '').split('#')[0]);
      if (!tocTitles.has(href)) tocTitles.set(href, (a.textContent ?? '').trim());
    }
  } else {
    const ncxItem = [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
    if (ncxItem) {
      const ncxPath = resolvePath(opfPath, ncxItem.href);
      const ncx = parseXml((await zip.file(ncxPath)?.async('string')) ?? '<x/>');
      for (const np of ncx.getElementsByTagNameNS('*', 'navPoint')) {
        const label = np.getElementsByTagNameNS('*', 'text')[0]?.textContent?.trim() ?? '';
        const src = np.getElementsByTagNameNS('*', 'content')[0]?.getAttribute('src') ?? '';
        const href = resolvePath(ncxPath, src.split('#')[0]);
        if (label && !tocTitles.has(href)) tocTitles.set(href, label);
      }
    }
  }

  const pages: PageText[] = [];
  const chapters: ChapterMark[] = [];
  let idx = 0;
  for (const item of spine) {
    if (!/x?html/.test(item.type)) continue;
    const path = resolvePath(opfPath, item.href);
    const raw = await zip.file(path)?.async('string');
    if (!raw) continue;
    const doc = parseHtml(raw);
    const text = htmlText(doc.body ?? doc.documentElement);
    if (!text) continue;
    idx++;
    const t = tocTitles.get(path) ?? doc.querySelector('h1,h2')?.textContent?.trim();
    if (t) chapters.push({ title: t.replace(/\s+/g, ' ').slice(0, 160), startIndex: idx });
    pages.push({ index: idx, label: null, text });
  }
  return { format: 'epub', title: title || stripExt(name), author, pages, chapters, needsOcr: [], hasPageLabels: false };
}

// ---- DOCX --------------------------------------------------------------------------------------------
async function extractDocx(name: string, data: ArrayBuffer): Promise<Extracted> {
  const zip = await JSZip.loadAsync(data);
  const xml = parseXml(await zip.file('word/document.xml')!.async('string'));
  let title = '';
  let author = '';
  const core = await zip.file('docProps/core.xml')?.async('string');
  if (core) {
    const c = parseXml(core);
    title = c.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() ?? '';
    author = c.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim() ?? '';
  }
  const sections: { heading: string | null; paras: string[] }[] = [{ heading: null, paras: [] }];
  for (const p of xml.getElementsByTagNameNS('*', 'p')) {
    const style = p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'val') ?? p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttribute('w:val') ?? '';
    const text = [...p.getElementsByTagNameNS('*', 't')].map((t) => t.textContent ?? '').join('').trim();
    if (!text) continue;
    if (/^(heading|başlık|baslik|title)\s*[12]?$/i.test(style) || /^(Heading1|Heading2|Title)$/i.test(style)) sections.push({ heading: text, paras: [] });
    else sections[sections.length - 1].paras.push(text);
  }
  const pages: PageText[] = [];
  const chapters: ChapterMark[] = [];
  for (const s of sections) {
    if (!s.paras.length && !s.heading) continue;
    const index = pages.length + 1;
    if (s.heading) chapters.push({ title: s.heading, startIndex: index });
    pages.push({ index, label: null, text: s.paras.join('\n\n') });
  }
  return { format: 'docx', title: title || stripExt(name), author, pages, chapters, needsOcr: [], hasPageLabels: false };
}

// ---- HTML --------------------------------------------------------------------------------------------
function extractHtml(name: string, raw: string): Extracted {
  const doc = parseHtml(raw);
  const title = doc.querySelector('title')?.textContent?.trim() || doc.querySelector('h1')?.textContent?.trim() || stripExt(name);
  const author = doc.querySelector('meta[name="author"]')?.getAttribute('content') ?? '';
  const body = doc.querySelector('article') ?? doc.body;
  const pages: PageText[] = [];
  const chapters: ChapterMark[] = [];
  // split at h1/h2 into sections
  let cur: { heading: string | null; html: string[] } = { heading: null, html: [] };
  const sections = [cur];
  for (const el of Array.from(body?.children ?? [])) {
    if (/^H[12]$/.test(el.tagName)) {
      cur = { heading: el.textContent?.trim() ?? null, html: [] };
      sections.push(cur);
    } else cur.html.push(el.outerHTML);
  }
  for (const s of sections) {
    const text = htmlText(parseHtml(s.html.join('')).body);
    if (!text) continue;
    const index = pages.length + 1;
    if (s.heading) chapters.push({ title: s.heading, startIndex: index });
    pages.push({ index, label: null, text });
  }
  return { format: 'html', title, author, pages, chapters, needsOcr: [], hasPageLabels: false };
}

// ---- TXT / MD / subtitles ---------------------------------------------------------------------------------
export function extractTxt(name: string, raw: string): Extracted {
  const text = cleanText(
    raw
      .replace(/^\uFEFF/, '')
      // subtitle files: drop cue numbers and timestamps
      .replace(/^\d+\s*$/gm, '')
      .replace(/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->.*$/gm, '')
      .replace(/^WEBVTT.*$/m, '')
  );
  const pages: PageText[] = [];
  const chapters: ChapterMark[] = [];
  const blocks = text.split(/\n(?=#{1,2} )/);
  for (const b of blocks) {
    const m = b.match(/^#{1,2} (.+)/);
    // keep sections to ~6000 chars so the reader can page through them
    const body = m ? b.slice(m[0].length).trim() : b;
    for (let i = 0; i < body.length || i === 0; i += 6000) {
      const index = pages.length + 1;
      if (m && i === 0) chapters.push({ title: m[1].trim(), startIndex: index });
      pages.push({ index, label: null, text: body.slice(i, i + 6000) });
      if (!body.length) break;
    }
  }
  if (!chapters.length) chapters.push(...detectChapters(pages));
  return { format: 'txt', title: stripExt(name), author: '', pages, chapters, needsOcr: [], hasPageLabels: false };
}
