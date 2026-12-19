// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { initDb, put, get, rawGet, all, del, wipeAll, exportAll, count } from '../src/core/db';
import { setNative, type NativeBridge } from '../src/platform/native';
import { stream, AiError, monthUsage } from '../src/core/ai';
import { loadSettings, updateSettings } from '../src/core/settings';
import { saveMemory, listMemories, deleteMemory, relevantMemories } from '../src/memory/memory';
import { importFile, retrieve, deleteDoc, docs } from '../src/library/library';
import { hashPin, setPin, checkPin, clearPin } from '../src/core/lock';

const key = crypto.getRandomValues(new Uint8Array(32));

function fakeNative(over: Partial<NativeBridge> = {}): NativeBridge {
  return {
    kind: 'web',
    setSecret: async () => {},
    deleteSecret: async () => {},
    secretStatus: async () => ({ present: true, tail: 'abcd' }),
    dataKey: async () => key,
    request: async (req, onChunk) => {
      if (req.path.startsWith('/v1/models')) return { status: 200, body: JSON.stringify({ data: [{ id: 'model-s', display_name: 'S', line: 'sonnet', lifecycle: 'active' }] }) };
      const sse = [
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"output_tokens":1}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Merhaba, "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"nasılsın?"}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}\n\n',
      ];
      for (const s of sse) onChunk?.(s.slice(0, 20)), onChunk?.(s.slice(20));
      return { status: 200, body: '' };
    },
    ...over,
  };
}

beforeAll(async () => {
  setNative(fakeNative());
  await initDb(key, 'test-db');
  await loadSettings();
});

describe('encrypted storage', () => {
  it('sensitive stores are ciphertext on disk and decrypt on read', async () => {
    await put('journal', { id: 'j1', text: 'Bugün sınırımı korudum', kind: 'entry' });
    const raw = await rawGet('journal', 'j1');
    expect(raw?.text).toBeUndefined();
    expect(ArrayBuffer.isView(raw?.ct)).toBe(true);
    expect(JSON.stringify(Array.from(raw!.ct as Uint8Array))).not.toContain('sinir');
    expect((await get<{ id: string; text: string }>('journal', 'j1'))?.text).toBe('Bugün sınırımı korudum');
  });
  it('a different key cannot read the data', async () => {
    const raw = await rawGet('journal', 'j1');
    const other = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'AES-GCM' }, false, ['decrypt']);
    await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(raw!.iv as Uint8Array) }, other, new Uint8Array(raw!.ct as Uint8Array))).rejects.toBeTruthy();
  });
  it('library text is stored in clear (not personal data)', async () => {
    await put('pages', { id: 'p1', docId: 'd', page: 1, label: '1', text: 'book text' });
    expect((await rawGet('pages', 'p1'))?.text).toBe('book text');
    await del('pages', 'p1');
  });
});

describe('memory manager', () => {
  it('creates, edits, filters and permanently deletes', async () => {
    const m = await saveMemory({ content: 'Prefers short, direct answers', category: 'preference' });
    await saveMemory({ content: 'Secret note', privacy: 'private' });
    expect((await listMemories()).length).toBe(2);
    expect(await relevantMemories('short answers please', 'studio')).toEqual(['Prefers short, direct answers']);
    await saveMemory({ ...m, enabled: false });
    expect(await relevantMemories('short answers please', 'studio')).toEqual([]);
    await deleteMemory(m.id);
    expect((await listMemories()).map((x) => x.content)).toEqual(['Secret note']);
    expect(await rawGet('memories', m.id)).toBeUndefined();
  });
});

describe('AI client over the bridge', () => {
  it('streams text, records usage', async () => {
    const seen: string[] = [];
    const r = await stream({ system: 's', messages: [{ role: 'user', content: 'selam' }], onText: (_d, f) => seen.push(f) });
    expect(r.text).toBe('Merhaba, nasılsın?');
    expect(r.model).toBe('model-s');
    expect(r.inputTokens).toBe(12);
    expect(r.outputTokens).toBe(7);
    expect(seen.at(-1)).toBe('Merhaba, nasılsın?');
    const u = await monthUsage();
    expect(u.requests).toBeGreaterThanOrEqual(1);
  });
  it('no key → clear error without a request', async () => {
    let called = false;
    setNative(fakeNative({ secretStatus: async () => ({ present: false }), request: async () => { called = true; return { status: 200, body: '' }; } }));
    await expect(stream({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ code: 'no_key' });
    expect(called).toBe(false);
    setNative(fakeNative());
  });
  it('provider unavailable / errors map to typed errors', async () => {
    setNative(fakeNative({ request: async () => ({ status: 0, body: '{"error":{"message":"fetch failed"}}' }) }));
    await expect(stream({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ code: 'network' });
    setNative(fakeNative({ request: async () => ({ status: 529, body: '{"error":{"message":"Overloaded"}}' }) }));
    await expect(stream({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toBeInstanceOf(AiError);
    setNative(fakeNative());
  });
  it('monthly limit blocks further requests', async () => {
    await updateSettings({ monthlyLimitUsd: 0.000001, priceInPerMTok: 1000, priceOutPerMTok: 1000 });
    await expect(stream({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ code: 'limit' });
    await updateSettings({ monthlyLimitUsd: 0, priceInPerMTok: 0, priceOutPerMTok: 0 });
  });
});

describe('library import and retrieval', () => {
  it('imports, dedupes, retrieves with citations and deletes everything', async () => {
    await updateSettings({ bilingualQueryExpansion: false });
    const text = '# Defusion\n' + 'Cognitive defusion means noticing thoughts as thoughts rather than facts. '.repeat(30) + '\n# Values\n' + 'Values are chosen life directions that guide committed action. '.repeat(30);
    const buf = new TextEncoder().encode(text).buffer as ArrayBuffer;
    const r = await importFile('act-notes.md', buf);
    expect(r.status).toBe('imported');
    const again = await importFile('act-notes.md', buf);
    expect(again.status).toBe('duplicate');
    const ret = await retrieve('what is cognitive defusion', { allowAi: false });
    expect(ret.passages[0].chunk.chapter).toBe('Defusion');
    expect(ret.sufficient).toBe(true);
    const none = await retrieve('options gamma hedging', { allowAi: false });
    expect(none.sufficient).toBe(false);
    if (r.status === 'imported') {
      await deleteDoc(r.doc.id);
      expect(await count('chunks')).toBe(0);
      expect((await docs()).size).toBe(0);
    }
  });
});

describe('PIN', () => {
  it('hashes with salt and verifies', async () => {
    expect(await hashPin('1234', '00ff')).toMatch(/^[0-9a-f]{64}$/);
    await setPin('4821');
    expect(await checkPin('4821')).toBe(true);
    expect(await checkPin('0000')).toBe(false);
    await clearPin();
    expect(await checkPin('anything')).toBe(true);
  });
});

describe('export and delete-all', () => {
  it('exports decrypted data, then wipes every store', async () => {
    const ex = await exportAll();
    expect((ex.journal as { text: string }[])[0].text).toBe('Bugün sınırımı korudum');
    await wipeAll();
    expect(await all('journal')).toEqual([]);
    expect(await count('usage')).toBe(0);
  });
});
