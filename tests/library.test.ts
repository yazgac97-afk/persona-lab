import { fold, tokenize, textFingerprint, fingerprintSimilarity, cleanText } from '../src/library/text';
import { chunkPages, detectChapters, splitSentences, MAX } from '../src/library/chunk';
import { Bm25, rrf, cosine } from '../src/library/bm25';
import { parseCitations, citeLabel } from '../src/library/library';
import { matchCatalog, CATALOG } from '../src/library/catalog';
import { itemsToText, extractTxt } from '../src/library/ingest';

describe('Turkish/English text folding', () => {
  it('folds dotted/dotless I and diacritics the same for query and text', () => {
    expect(fold('DÜŞÜNCE')).toBe('dusunce');
    expect(fold('İstanbul ılık IŞIK')).toBe('istanbul ilik isik');
    expect(tokenize('Düşüncelerimizi değiştirmek')).toEqual(tokenize('dusuncelerimizi degistirmek'));
  });
  it('drops stopwords in both languages', () => {
    expect(tokenize('the and ve ile bir')).toEqual([]);
  });
});

describe('chunking', () => {
  const para = (n: number) => `Paragraph ${n}. ` + 'Cognitive restructuring examines the evidence for a thought. '.repeat(6);
  const pages = Array.from({ length: 6 }, (_, i) => ({ index: i + 1, label: String(i + 11), text: [para(i * 2), para(i * 2 + 1)].join('\n\n') }));
  const chapters = [{ title: 'Chapter 1 Intro', startIndex: 1 }, { title: 'Chapter 2 Method', startIndex: 4 }];
  const chunks = chunkPages(pages, chapters);
  it('respects size limits and keeps real page labels', () => {
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(MAX + 400);
    expect(chunks[0].pageStart).toBe('11');
  });
  it('never crosses a chapter boundary', () => {
    for (const c of chunks) {
      const startsIn2 = Number(c.pageStart) >= 14;
      expect(c.chapter).toBe(startsIn2 ? 'Chapter 2 Method' : 'Chapter 1 Intro');
      if (!startsIn2) expect(Number(c.pageEnd)).toBeLessThan(14);
    }
  });
  it('null page labels stay null (no invented page numbers)', () => {
    const c = chunkPages([{ index: 1, label: null, text: para(1) }]);
    expect(c[0].pageStart).toBeNull();
  });
  it('detects chapter headings heuristically', () => {
    const d = detectChapters([{ index: 3, label: '3', text: 'BÖLÜM 2 Duygu Düzenleme\nMetin...' }, { index: 4, label: '4', text: 'normal text' }]);
    expect(d).toEqual([{ title: 'BÖLÜM 2 Duygu Düzenleme', startIndex: 3 }]);
  });
  it('splits sentences', () => {
    expect(splitSentences('Bir. İki? Üç!')).toEqual(['Bir.', 'İki?', 'Üç!']);
  });
});

describe('BM25 + fusion', () => {
  const b = new Bm25();
  b.add([
    { id: 'a', text: 'Bilişsel davranışçı terapi otomatik düşünceleri inceler.' },
    { id: 'b', text: 'Acceptance and commitment therapy builds psychological flexibility.' },
    { id: 'c', text: 'Kabul ve kararlılık terapisi psikolojik esnekliği geliştirir.' },
  ]);
  it('finds Turkish documents with unaccented queries', () => {
    expect(b.search('otomatik dusunceler')[0].id).toBe('a');
    expect(b.search('psikolojik esneklik')[0].id).toBe('c');
  });
  it('reports coverage for sufficiency checks', () => {
    expect(b.coverage('psychological flexibility')).toBe(1);
    expect(b.coverage('quantum chromodynamics')).toBe(0);
  });
  it('RRF rewards items ranked well in several lists', () => {
    const f = rrf([[{ id: 'x' }, { id: 'y' }], [{ id: 'y' }, { id: 'z' }]]);
    expect(f[0].id).toBe('y');
  });
  it('cosine', () => {
    expect(cosine(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1);
    expect(cosine(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0);
  });
});

describe('citations', () => {
  it('parses [S#] markers', () => {
    expect(parseCitations('A [S1] and B [S12].')).toEqual([{ t: 'text', v: 'A ' }, { t: 'cite', n: 1 }, { t: 'text', v: ' and B ' }, { t: 'cite', n: 12 }, { t: 'text', v: '.' }]);
  });
  it('shows pages only when the format really has them', () => {
    const doc = { title: 'T', author: 'A', hasPageLabels: true } as never;
    expect(citeLabel({ doc, chunk: { chapter: 'Ch 1', pageStart: '12', pageEnd: '13' } as never })).toBe('T · A · Ch 1 · pp. 12–13');
    expect(citeLabel({ doc: { ...(doc as object), hasPageLabels: false } as never, chunk: { chapter: 'Ch 1', pageStart: '1', pageEnd: '1' } as never })).toBe('T · A · Ch 1');
  });
});

describe('catalog', () => {
  it('has all 22 starter titles with labels', () => {
    expect(CATALOG.length).toBe(22);
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(22);
  });
  it('matches imported books by title words', () => {
    expect(matchCatalog('Mind over Mood, Second Edition', 'Greenberger')?.id).toBe('mind-over-mood');
    expect(matchCatalog('DBT® Skills Training Manual 2nd ed', '')?.id).toBe('linehan-dbt-manual');
    expect(matchCatalog('A random cookbook', '')).toBeNull();
  });
});

describe('duplicate detection', () => {
  const text = 'Lorem ipsum emotion regulation strategies '.repeat(300);
  it('same text in different formats is detected', () => {
    expect(fingerprintSimilarity(textFingerprint(text), textFingerprint(cleanText(text + '\n')))).toBeGreaterThanOrEqual(0.75);
    expect(fingerprintSimilarity(textFingerprint(text), textFingerprint('Totally different book about trading. '.repeat(300)))).toBeLessThan(0.75);
  });
});

describe('extraction helpers', () => {
  it('joins PDF text items into paragraphs', () => {
    const t = itemsToText([
      { str: 'First line', hasEOL: true, transform: [1, 0, 0, 10, 0, 700], height: 10 },
      { str: 'second line', hasEOL: true, transform: [1, 0, 0, 10, 0, 688], height: 10 },
      { str: 'New paragraph', hasEOL: true, transform: [1, 0, 0, 10, 0, 640], height: 10 },
    ]);
    expect(t).toBe('First line\nsecond line\n\nNew paragraph\n');
  });
  it('reads subtitles and markdown sections', () => {
    const e = extractTxt('scene.srt', '1\n00:00:01,000 --> 00:00:02,000\nMerhaba.\n\n2\n00:00:03,000 --> 00:00:04,000\nNasılsın?');
    expect(e.pages[0].text).toContain('Merhaba.');
    expect(e.pages[0].text).not.toContain('-->');
    const md = extractTxt('notes.md', '# Giriş\nmetin\n# Yöntem\ndaha fazla');
    expect(md.chapters.map((c) => c.title)).toEqual(['Giriş', 'Yöntem']);
    expect(md.hasPageLabels).toBe(false);
  });
});
