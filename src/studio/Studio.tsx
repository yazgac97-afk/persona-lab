import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Square, Send, FileText, Trash2, PanelLeft, SlidersHorizontal, ShieldAlert, Phone } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { stream, type ChatTurn } from '../core/ai';
import { native } from '../platform/native';
import { Check, Composer, ErrorNote, Modal, Seg, toast } from '../ui/kit';
import { go } from '../ui/routes';
import { MODES, DEFAULT_CUSTOM, SESSION_PHASES, systemPrompt, type ConvLang, type CustomConfig, type ModeId, type SessionPhase } from './prompts';
import { assessRisk, type RiskLevel } from './safety';
import { addMessage, deleteConversation, generateReport, getConversation, listConversations, messagesOf, saveConversation, type ConversationRec, type MessageRec, type ReportRec } from './conversations';
import { relevantMemories } from '../memory/memory';
import { retrieve, sourcesBlock, citeLabel } from '../library/library';
import { MessageBody } from './MessageBody';
import { ReportEditor } from './ReportEditor';

interface LiveMsg { id: string; role: 'user' | 'assistant'; content: string; sources?: MessageRec['sources']; risk?: RiskLevel }

export function Studio({ arg }: { arg?: string }) {
  const t = useT();
  const s = useSettings();
  const [convs, setConvs] = useState<ConversationRec[]>([]);
  const [conv, setConv] = useState<ConversationRec | null>(null);
  const [msgs, setMsgs] = useState<LiveMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hasKey, setHasKey] = useState(true);
  const [showSide, setShowSide] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [risk, setRisk] = useState<RiskLevel>('none');
  const [report, setReport] = useState<ReportRec | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  // draft settings for a conversation that has not been created yet
  const [draft, setDraft] = useState({ mode: 'reflective' as ModeId, lang: s.lang as ConvLang, structured: false, phase: 'checkin' as SessionPhase, useLibrary: false, useMemory: true, custom: DEFAULT_CUSTOM, private: false });
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => setConvs((await listConversations()).filter((c) => c.module === 'studio')), []);
  useEffect(() => { void refresh(); void native().secretStatus('anthropic').then((x) => setHasKey(x.present)); }, [refresh]);

  useEffect(() => {
    if (!arg || arg === 'new') { setConv(null); setMsgs([]); setRisk('none'); return; }
    void (async () => {
      const c = await getConversation(arg);
      if (!c) return;
      setConv(c);
      setDraft((d) => ({ ...d, mode: c.mode, lang: c.lang, structured: c.structured, phase: c.phase, useLibrary: c.useLibrary, useMemory: c.useMemory, custom: c.custom ?? DEFAULT_CUSTOM, private: false }));
      setMsgs((await messagesOf(c.id)).map((m) => ({ id: m.id, role: m.role, content: m.content, sources: m.sources, risk: m.risk })));
    })();
  }, [arg]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }); }, [msgs]);

  const cfg = conv ?? null;
  const settingsNow = { mode: draft.mode, lang: draft.lang, structured: draft.structured, phase: draft.phase, useLibrary: draft.useLibrary, useMemory: draft.useMemory, custom: draft.custom };

  const persistSettings = async (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (cfg && !next.private) {
      const saved = await saveConversation({ ...cfg, mode: next.mode, lang: next.lang, structured: next.structured, phase: next.phase, useLibrary: next.useLibrary, useMemory: next.useMemory, custom: next.custom });
      setConv(saved);
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setError(null);
    const r = assessRisk(text);
    if (r !== 'none') setRisk(r);
    let c = cfg;
    if (!c && !draft.private) {
      c = await saveConversation({ module: 'studio', title: text.slice(0, 60), ...settingsNow });
      setConv(c);
      history.replaceState(null, '', `#/studio/${c.id}`);
    }
    const userMsg: LiveMsg = { id: crypto.randomUUID(), role: 'user', content: text, risk: r };
    const base = [...msgs, userMsg];
    setMsgs(base);
    setInput('');
    if (c && !draft.private) await addMessage({ id: userMsg.id, conversationId: c.id, role: 'user', content: text, risk: r });

    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const asstId = crypto.randomUUID();
    setMsgs([...base, { id: asstId, role: 'assistant', content: '' }]);
    try {
      const memories = draft.useMemory ? await relevantMemories(base.slice(-6).map((m) => m.content).join('\n'), 'studio') : [];
      let sources: MessageRec['sources'] | undefined;
      let librarySources: string | undefined;
      if (draft.useLibrary) {
        const ret = await retrieve(text, { k: 5, allowAi: false });
        if (ret.passages.length && ret.sufficient) {
          librarySources = sourcesBlock(ret.passages);
          sources = ret.passages.map((p) => ({ n: p.n, label: citeLabel(p), chunkId: p.chunk.id, docId: p.doc.id, pageIndex: p.chunk.pageIndex }));
        }
      }
      const system = systemPrompt({ ...settingsNow, memories, librarySources });
      const turns: ChatTurn[] = base.slice(-40).map((m) => ({ role: m.role, content: m.content }));
      const res = await stream({
        system, messages: turns, kind: 'chat', purpose: 'studio', maxTokens: 1800, signal: ctrl.signal,
        onText: (_d, full) => setMsgs((cur) => cur.map((m) => (m.id === asstId ? { ...m, content: full } : m))),
      });
      const used = sources?.filter((x) => res.text.includes(`[S${x.n}]`));
      setMsgs((cur) => cur.map((m) => (m.id === asstId ? { ...m, content: res.text, sources: used } : m)));
      if (c && !draft.private) {
        await addMessage({ id: asstId, conversationId: c.id, role: 'assistant', content: res.text, sources: used });
        await saveConversation({ ...c, ...settingsNow });
        void refresh();
      }
    } catch (e) {
      setError(e);
      setMsgs((cur) => cur.filter((m) => !(m.id === asstId && !m.content)));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const endSession = async () => {
    if (msgs.length < 2) return;
    setReportBusy(true);
    setError(null);
    try {
      const rep = await generateReport(cfg?.id ?? 'private', msgs.map((m) => ({ role: m.role, content: m.content })));
      setReport(rep);
    } catch (e) {
      setError(e);
    } finally {
      setReportBusy(false);
    }
  };

  const nextPhase = () => {
    const i = SESSION_PHASES.indexOf(draft.phase);
    if (i < SESSION_PHASES.length - 1) void persistSettings({ phase: SESSION_PHASES[i + 1] });
  };

  const modeLabel = (id: ModeId) => { const m = MODES.find((x) => x.id === id)!; return s.lang === 'tr' ? m.tr : m.en; };
  const modeDesc = MODES.find((x) => x.id === draft.mode)!;

  return (
    <div className="chat-layout">
      <aside className={`chat-side${showSide ? ' show' : ''}`}>
        <div className="panel-b"><button className="btn primary" style={{ width: '100%' }} onClick={() => { setShowSide(false); go('studio', 'new'); }}><Plus />{t('studioNew')}</button></div>
        <div className="list">
          {convs.map((c) => (
            <div key={c.id} className={`list-item clickable${conv?.id === c.id ? ' active' : ''}`} style={conv?.id === c.id ? { background: 'var(--accent-weak)' } : undefined} onClick={() => { setShowSide(false); go('studio', c.id); }}>
              <div className="grow">
                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.title || '—'}</div>
                <div className="tiny faint">{modeLabel(c.mode)} · {fmtDate(c.updatedAt, s.lang, true)}</div>
              </div>
            </div>
          ))}
          {!convs.length && <div className="empty small">{t('none')}</div>}
        </div>
      </aside>
      <section className="chat-main">
        <div className="chat-toolbar">
          <button className="btn icon sm show-mobile" onClick={() => setShowSide((x) => !x)} aria-label={t('histConversations')}><PanelLeft /></button>
          <select className="select" style={{ width: 'auto' }} value={draft.mode} onChange={(e) => void persistSettings({ mode: e.target.value as ModeId })} aria-label={t('studioMode')}>
            {MODES.map((m) => <option key={m.id} value={m.id}>{s.lang === 'tr' ? m.tr : m.en}</option>)}
          </select>
          {draft.mode === 'custom' && <button className="btn sm" onClick={() => setShowCustom(true)}><SlidersHorizontal />{t('studioCustomize')}</button>}
          <Seg value={draft.lang} onChange={(v) => void persistSettings({ lang: v })} options={[{ v: 'tr', label: 'TR' }, { v: 'en', label: 'EN' }, { v: 'mixed', label: 'TR+EN' }]} />
          <Check checked={draft.structured} onChange={(v) => void persistSettings({ structured: v })}>{t('studioStructured')}</Check>
          <Check checked={draft.useLibrary} onChange={(v) => void persistSettings({ useLibrary: v })}>{t('studioUseLibrary')}</Check>
          <Check checked={draft.useMemory} onChange={(v) => void persistSettings({ useMemory: v })}>{t('studioUseMemory')}</Check>
          {!cfg && <Check checked={draft.private} onChange={(v) => setDraft((d) => ({ ...d, private: v }))}>{t('studioPrivate')}</Check>}
          <span className="spacer" />
          <button className="btn sm" disabled={msgs.length < 2 || busy || reportBusy} onClick={() => void endSession()}><FileText />{reportBusy ? t('reportGenerating') : t('studioEnd')}</button>
          {cfg && <button className="btn sm icon ghost danger" title={t('delete')} onClick={async () => { if (confirm(t('areYouSure'))) { await deleteConversation(cfg.id); await refresh(); go('studio', 'new'); } }}><Trash2 /></button>}
        </div>
        {draft.structured && (
          <div className="chat-toolbar" style={{ paddingTop: 6, paddingBottom: 6 }}>
            <div className="phases">
              {SESSION_PHASES.map((p, i) => (
                <button key={p} className={`phase${p === draft.phase ? ' on' : i < SESSION_PHASES.indexOf(draft.phase) ? ' done' : ''}`} onClick={() => void persistSettings({ phase: p })}>{i + 1}. {t(`phase_${p}`)}</button>
              ))}
            </div>
            <button className="btn sm ghost" onClick={nextPhase} disabled={draft.phase === 'summary'}>{t('nextPhase')} →</button>
          </div>
        )}
        <div className="chat-scroll" ref={scrollRef}>
          <div className="chat-inner">
            {!hasKey && <div className="notice warn"><b>{t('noKeyTitle')}</b><div className="small">{t('noKeyBody')}</div><div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => go('settings')}>{t('goSettings')}</button></div></div>}
            {!msgs.length && (
              <div className="col" style={{ padding: '30px 0' }}>
                <div style={{ fontSize: '1.15em' }}>{t('studioEmpty')}</div>
                <div className="muted small">{modeLabel(draft.mode)} — {s.lang === 'tr' ? modeDesc.descTr : modeDesc.descEn}</div>
              </div>
            )}
            {msgs.map((m) => (
              <div key={m.id} className={`msg ${m.role}`}>
                {m.role === 'assistant' && !m.content ? <span className="typing" aria-label={t('studioThinking')}><i /><i /><i /></span> : <MessageBody text={m.content} sources={m.sources} />}
              </div>
            ))}
            {risk !== 'none' && <SafetyPanel level={risk} onClose={() => setRisk('none')} />}
            <ErrorNote error={error} onRetry={undefined} />
          </div>
        </div>
        <div className="composer">
          <div className="composer-inner">
            <Composer value={input} onChange={setInput} onSubmit={() => void send()} placeholder={t('studioPlaceholder')} />
            {busy ? <button className="btn icon" onClick={() => abortRef.current?.abort()} aria-label={t('stop')}><Square /></button> : <button className="btn primary icon" onClick={() => void send()} disabled={!input.trim()} aria-label={t('send')}><Send /></button>}
          </div>
          <div className="tiny faint" style={{ textAlign: 'center', marginTop: 4 }}>{t('studioDisclaimer')}</div>
        </div>
      </section>
      {showCustom && <CustomModal value={draft.custom} onClose={() => setShowCustom(false)} onSave={(c) => { void persistSettings({ custom: c }); setShowCustom(false); }} />}
      {report && (
        <ReportEditor
          report={report}
          lang={s.lang}
          onClose={() => setReport(null)}
          onSaved={async (rep) => {
            if (cfg) await saveConversation({ ...cfg, reportId: rep.id });
            setReport(null);
            toast(t('save') + ' ✓');
            void refresh();
          }}
        />
      )}
    </div>
  );
}

export function SafetyPanel({ level, onClose }: { level: RiskLevel; onClose: () => void }) {
  const t = useT();
  const urgent = level === 'urgent';
  return (
    <div className={`notice ${urgent ? 'danger' : 'warn'}`} role="alert">
      <div className="row"><ShieldAlert style={{ width: 18, color: urgent ? 'var(--danger)' : 'var(--warn)' }} /><b className="grow">{urgent ? t('safetyTitle') : t('safetyConcernTitle')}</b><button className="btn sm ghost" onClick={onClose}>{t('close')}</button></div>
      <p style={{ margin: '6px 0' }}>{urgent ? t('safetyBody') : t('safetyConcernBody')}</p>
      <div className="row wrap">
        <a className="btn sm primary" href="tel:112"><Phone />{t('call112')}</a>
        <span className="tiny faint">{t('safetyNotService')}</span>
      </div>
    </div>
  );
}

function CustomModal({ value, onSave, onClose }: { value: CustomConfig; onSave: (c: CustomConfig) => void; onClose: () => void }) {
  const t = useT();
  const [c, setC] = useState(value);
  const lvl = (k: 'depth' | 'directness' | 'questions', label: string) => (
    <label className="field">{label}<Seg value={c[k]} onChange={(v) => setC({ ...c, [k]: v })} options={[{ v: 1 as const, label: '1' }, { v: 2 as const, label: '2' }, { v: 3 as const, label: '3' }]} /></label>
  );
  return (
    <Modal title={t('studioCustomize')} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" onClick={() => onSave(c)}>{t('save')}</button></>}>
      <div className="col" style={{ gap: 14 }}>
        <label className="field">{t('cStyle')}<Seg value={c.style} onChange={(v) => setC({ ...c, style: v })} options={[{ v: 'warm', label: t('cStyleWarm') }, { v: 'neutral', label: t('cStyleNeutral') }, { v: 'crisp', label: t('cStyleCrisp') }]} /></label>
        {lvl('depth', t('cDepth'))}
        {lvl('directness', t('cDirect'))}
        {lvl('questions', t('cQuestions'))}
        <label className="field">{t('cLength')}<Seg value={c.length} onChange={(v) => setC({ ...c, length: v })} options={[{ v: 'short', label: t('cShort') }, { v: 'medium', label: t('cMedium') }, { v: 'long', label: t('cLong') }]} /></label>
        <label className="field">{t('cCite')}<Seg value={c.citations} onChange={(v) => setC({ ...c, citations: v })} options={[{ v: 'never', label: t('cCiteNever') }, { v: 'when-relevant', label: t('cCiteRel') }, { v: 'often', label: t('cCiteOften') }]} /></label>
      </div>
    </Modal>
  );
}
