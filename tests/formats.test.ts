// @vitest-environment jsdom
import JSZip from 'jszip';
import { extract } from '../src/library/ingest';

async function makeEpub(): Promise<ArrayBuffer> {
  const z = new JSZip();
  z.file('mimetype', 'application/epub+zip');
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test Kitabı</dc:title><dc:creator>Ayşe Yazar</dc:creator></metadata>
  <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/></manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`);
  z.file('OEBPS/nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><nav><ol><li><a href="text/ch1.xhtml">Birinci Bölüm</a></li><li><a href="text/ch2.xhtml#x">İkinci Bölüm</a></li></ol></nav></body></html>');
  z.file('OEBPS/text/ch1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Bir</h1><p>Duygular bilgi taşır.</p><p>İkinci paragraf.</p></body></html>');
  z.file('OEBPS/text/ch2.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Kabul, değişimin önkoşuludur.</p><script>x()</script></body></html>');
  return z.generateAsync({ type: 'arraybuffer' });
}

async function makeDocx(): Promise<ArrayBuffer> {
  const z = new JSZip();
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Research Notes</w:t></w:r></w:p>
    <w:p><w:r><w:t>Values clarification </w:t></w:r><w:r><w:t>helps choices.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Second</w:t></w:r></w:p>
    <w:p><w:r><w:t>More text.</w:t></w:r></w:p></w:body></w:document>`);
  z.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="x" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>My Notes</dc:title><dc:creator>Eray</dc:creator></cp:coreProperties>');
  return z.generateAsync({ type: 'arraybuffer' });
}

describe('format extraction', () => {
  it('EPUB: metadata, spine order, toc chapters, no page numbers, no scripts', async () => {
    const e = await extract('book.epub', await makeEpub());
    expect(e.title).toBe('Test Kitabı');
    expect(e.author).toBe('Ayşe Yazar');
    expect(e.pages.map((p) => p.label)).toEqual([null, null]);
    expect(e.chapters.map((c) => c.title)).toEqual(['Birinci Bölüm', 'İkinci Bölüm']);
    expect(e.pages[0].text).toContain('Duygular bilgi taşır.\n\nİkinci paragraf.');
    expect(e.pages[1].text).not.toContain('x()');
  });
  it('DOCX: headings become sections, runs are joined', async () => {
    const e = await extract('notes.docx', await makeDocx());
    expect(e.title).toBe('My Notes');
    expect(e.chapters.map((c) => c.title)).toEqual(['Research Notes', 'Second']);
    expect(e.pages[0].text).toBe('Values clarification helps choices.');
  });
  it('HTML: sections by h1/h2', async () => {
    const html = '<html><head><title>Article</title><meta name="author" content="Dr X"></head><body><h1>Intro</h1><p>One.</p><h2>Body</h2><p>Two.</p><script>bad()</script></body></html>';
    const e = await extract('a.html', new TextEncoder().encode(html).buffer as ArrayBuffer);
    expect(e.title).toBe('Article');
    expect(e.author).toBe('Dr X');
    expect(e.chapters.map((c) => c.title)).toEqual(['Intro', 'Body']);
    expect(e.pages.map((p) => p.text).join(' ')).not.toContain('bad()');
  });
  it('rejects unknown formats', async () => {
    await expect(extract('x.exe', new ArrayBuffer(1))).rejects.toThrow();
  });
});
