import { SseParser, parseJsonLoose, pickDefault, costUsd } from '../src/core/ai';
import { schedule } from '../src/core/srs';
import { assessRisk } from '../src/studio/safety';
import { usableIn, type MemoryRec } from '../src/memory/memory';
import { S } from '../src/i18n/strings';
import { DEFAULTS } from '../src/core/settings';
import { systemPrompt } from '../src/studio/prompts';

describe('SSE parser', () => {
  it('reassembles events split across chunks', () => {
    const p = new SseParser();
    const a = p.feed('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Mer');
    expect(a).toEqual([]);
    const b = p.feed('haba"}}\n\nevent: ping\ndata: {"type":"ping"}\n\n');
    expect(b.map((x) => JSON.parse(x).type)).toEqual(['content_block_delta', 'ping']);
    expect(JSON.parse(b[0]).delta.text).toBe('Merhaba');
  });
  it('handles CRLF', () => {
    expect(new SseParser().feed('data: {"a":1}\r\n\r\n')).toEqual(['{"a":1}']);
  });
});

describe('JSON from model output', () => {
  it('reads fenced and surrounded JSON', () => {
    expect(parseJsonLoose<{ a: number }>('Here:\n```json\n{"a": 2}\n```')).toEqual({ a: 2 });
    expect(parseJsonLoose<number[]>('Order: [3,1,2] done')).toEqual([3, 1, 2]);
    expect(() => parseJsonLoose('no json here')).toThrow();
  });
});

describe('model choice', () => {
  it('picks newest active sonnet-line model, never hard-coded', () => {
    const m = [
      { id: 'x-opus', display_name: 'O', line: 'opus', lifecycle: 'active' },
      { id: 'x-sonnet-old', display_name: 'S0', line: 'sonnet', lifecycle: 'deprecated' },
      { id: 'x-sonnet-new', display_name: 'S1', line: 'sonnet', lifecycle: 'active' },
    ];
    expect(pickDefault(m)).toBe('x-sonnet-new');
    expect(pickDefault([{ id: 'only', display_name: 'o', line: null }])).toBe('only');
    expect(pickDefault([])).toBe('');
  });
  it('costs come from user-entered prices', () => {
    expect(costUsd(1_000_000, 500_000, { ...DEFAULTS, priceInPerMTok: 3, priceOutPerMTok: 15 })).toBeCloseTo(10.5);
    expect(costUsd(1_000_000, 1_000_000, DEFAULTS)).toBe(0);
  });
});

describe('spaced repetition', () => {
  const base = { interval: 0, ease: 2.5, reps: 0, lapses: 0 };
  it('grows intervals on success and resets on failure', () => {
    const a = schedule(base, 'good', 0);
    expect(a.interval).toBe(1);
    const b = schedule(a, 'good', 0);
    expect(b.interval).toBe(6);
    const c = schedule(b, 'good', 0);
    expect(c.interval).toBeGreaterThan(6);
    const d = schedule(c, 'again', 0);
    expect(d.reps).toBe(0);
    expect(d.due).toBe(600_000);
    expect(d.ease).toBeGreaterThanOrEqual(1.3);
  });
});

describe('safety detection (TR + EN)', () => {
  it('flags urgent phrases in Turkish with or without diacritics', () => {
    expect(assessRisk('Bazen gerçekten ölmek istiyorum')).toBe('urgent');
    expect(assessRisk('bazen olmek istiyorum')).toBe('urgent');
    expect(assessRisk('İNTİHAR etmeyi düşündüm')).toBe('urgent');
    expect(assessRisk('I want to end my life')).toBe('urgent');
  });
  it('flags concern and ignores ordinary talk', () => {
    expect(assessRisk('Kendimi çok umutsuz hissediyorum')).toBe('concern');
    expect(assessRisk('Bugün toplantıda gerildim ama idare ettim')).toBe('none');
    expect(assessRisk('The deadline is killing me, haha')).toBe('none');
  });
});

describe('memory permissions', () => {
  const m = (p: Partial<MemoryRec>): MemoryRec => ({ id: Math.random().toString(), scope: 'studio', category: 'context', content: 'x', source: 's', status: 'confirmed', privacy: 'normal', enabled: true, ...p });
  const mems = [
    m({ id: 'a' }),
    m({ id: 'b', status: 'proposed' }),
    m({ id: 'c', enabled: false }),
    m({ id: 'd', privacy: 'private' }),
    m({ id: 'e', scope: 'character' }),
    m({ id: 'f', scope: 'character', privacy: 'sensitive' }),
    m({ id: 'g', scope: 'global' }),
  ];
  it('uses only confirmed, enabled, non-private memories of the module', () => {
    expect(usableIn(mems, 'studio', false).map((x) => x.id).sort()).toEqual(['a', 'g']);
  });
  it('crosses modules only when allowed, and never for sensitive items', () => {
    expect(usableIn(mems, 'studio', true).map((x) => x.id).sort()).toEqual(['a', 'e', 'g']);
    expect(usableIn(mems, 'character', false).map((x) => x.id).sort()).toEqual(['e', 'f', 'g']);
  });
  it('memory switched off globally sends nothing', () => {
    expect(usableIn(mems, 'studio', true, false)).toEqual([]);
  });
});

describe('localisation', () => {
  it('every string has Turkish and English', () => {
    for (const [k, [tr, en]] of Object.entries(S)) {
      expect(tr.trim(), k).not.toBe('');
      expect(en.trim(), k).not.toBe('');
    }
  });
  it('placeholders match between languages', () => {
    for (const [k, [tr, en]] of Object.entries(S)) {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(ph(tr), k).toBe(ph(en));
    }
  });
  it('Turkish casing is correct', () => {
    expect('istanbul'.toLocaleUpperCase('tr-TR')).toBe('İSTANBUL');
    expect('IŞIK'.toLocaleLowerCase('tr-TR')).toBe('ışık');
  });
});

describe('system prompts', () => {
  it('performance mode forbids individual financial advice; safety always present', () => {
    const p = systemPrompt({ mode: 'performance', lang: 'tr' });
    expect(p).toMatch(/Never give individualised financial/);
    expect(p).toMatch(/112/);
    expect(p).toMatch(/natural, contemporary Turkish/);
  });
  it('includes memories and library sources only when given', () => {
    expect(systemPrompt({ mode: 'free', lang: 'en' })).not.toMatch(/approved for you to remember/);
    expect(systemPrompt({ mode: 'free', lang: 'en', memories: ['likes short answers'] })).toMatch(/likes short answers/);
  });
});
