import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Trash2, BookOpen, Sparkles, ScanText, Send, Square, GitCompare } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { ask } from '../core/ai';
import { Check, Composer, ErrorNote, toast } from '../ui/kit';
import { go } from '../ui/routes';
import { CATALOG, EVIDENCE_LABEL, KIND_LABEL } from './catalog';
import { answerFromLibrary, citeLabel, deleteDoc, docs, embedDoc, importFile, keepOriginal, onLibraryChange, originalOf, replacePageText, updateDoc, type DocRec, type Retrieval } from './library';
import { formatOf, renderPdfPage } from './ingest';
import { EMBED_MODEL } from './embed';
import { MessageBody } from '../studio/MessageBody';

export function LibraryPage({ arg }: { arg?: string }) {
  const t = useT();
  const s = useSettings();
  const [list, setList] = useState<DocRec[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [dup, setDup] = useState<{ name: string; data: ArrayBuffer; title: string; reason: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => setList([...(await docs()).values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))), []);
  useEffect(() => { void refresh(); return onLibraryChange(() => void refresh()); }, [refresh]);
  useEffect(() => { if (arg === 'import') fileRef.current?.click(); }, [arg]);

  const doImport = async (name: string, data: ArrayBuffer, force = false) => {
    if (!formatOf(name)) { toast(t('libUnsupported', { x: name })); return; }
    setProgress(t('libImporting', { x: name }));
    try {
      const r = await importFile(name, data, { force, onProgress: (p) => setProgress(`${t('libImporting', { x: name })} ${Math.round(p * 100)}%`) });
      if (r.status === 'duplicate') setDup({ name, data, title: r.existing.title, reason: r.reason });
      else if (keep) await keepOriginal(r.doc.id, data);
    } catch (e) {
      setError(e);
    } finally {
      setProgress(null);
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) await doImport(f.name, await f.arrayBuffer());
    if (fileRef.current) fileRef.current.value = '';
  };

  const byCatalog = new Map(list.filter((d) => d.catalogId).map((d) => [d.catalogId!, d]));

  return (
    <div className="page">
      <div className="grid two">
        <div className="panel">
          <div className="panel-h"><Upload size={16} /> {t('libImport')}</div>
          <div className="panel-b col">
            <div className="muted small">{t('libImportHint')}</div>
            <input ref={fileRef} type="file" multiple accept=".pdf,.epub,.docx,.txt,.md,.html,.htm,.srt,.vtt" className="hidden" onChange={(e) => void onFiles(e.target.files)} />
            <div className="row wrap">
              <button className="btn primary" onClick={() => fileRef.current?.click()} disabled={!!progress}><Upload />{t('libImport')}</button>
              <Check checked={keep} onChange={setKeep}>{t('libKeepOriginal')}</Check>
            </div>
            {progress && <div className="small mono">{progress}</div>}
            {dup && (
              <div className="notice warn col">
                <span>{dup.reason === 'same-file' ? t('libDuplicate', { x: dup.title }) : t('libDuplicateText', { x: dup.title })}</span>
                <div className="row"><button className="btn sm" onClick={() => { const d = dup; setDup(null); void doImport(d.name, d.data, true); }}>{t('libImportAnyway')}</button><button className="btn sm ghost" onClick={() => setDup(null)}>{t('cancel')}</button></div>
              </div>
            )}
            <ErrorNote error={error} />
          </div>
        </div>
        <AskLibrary lang={s.lang} disabled={!list.length} />
      </div>

      <div className="section-title">{t('libDocs')}</div>
      <div className="panel">
        {!list.length && <div className="empty">{t('libEmpty')}</div>}
        <div className="list">{list.map((d) => <DocRow key={d.id} d={d} />)}</div>
      </div>

      <div className="section-title">{t('libCatalog')}</div>
      <div className="muted small" style={{ marginBottom: 8 }}>{t('libCatalogNote')}</div>
      {(['psychology', 'character'] as const).map((g) => (
        <div key={g} className="panel" style={{ marginBottom: 12 }}>
          <div className="list">
            {CATALOG.filter((c) => c.group === g).map((c) => {
              const have = byCatalog.get(c.id);
              const ev = EVIDENCE_LABEL[c.evidence];
              return (
                <div key={c.id} className={`list-item${have ? ' clickable' : ''}`} onClick={have ? () => go('reader', `${have.id}@1`) : undefined}>
                  <div className="grow">
                    <div><b>{c.title}</b> <span className="muted small">— {c.authors}</span></div>
                    <div className="row wrap tiny" style={{ marginTop: 2 }}>
                      <span className="muted">{c.use[s.lang]}</span>
                      <span className="tag">{KIND_LABEL[c.kind][s.lang]}</span>
                      <span className={`tag ${ev.tier <= 1 ? 'ok' : ev.tier >= 5 ? 'warn' : ''}`}>{ev[s.lang]}</span>
                    </div>
                  </div>
                  {have ? <span className="tag ok">{t('libAvailable')}</span> : <span className="tag">{t('libMissing')}</span>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function DocRow({ d }: { d: DocRec }) {
  const t = useT();
  const s = useSettings();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const cat = d.catalogId ? CATALOG.find((c) => c.id === d.catalogId) : null;

  const embed = async () => {
    setBusy('0%');
    setErr(null);
    try { await embedDoc(d.id, (p) => setBusy(`${Math.round(p * 100)}%`)); toast(t('libSemanticOn')); } catch (e) { setErr(e); } finally { setBusy(null); }
  };

  const ocr = async () => {
    const data = await originalOf(d.id);
    if (!data) { toast(t('libKeepOriginal')); return; }
    setErr(null);
    try {
      let i = 0;
      for (const page of d.needsOcr) {
        setBusy(`OCR ${++i}/${d.needsOcr.length}`);
        const img = await renderPdfPage(data, page);
        const text = await ask({
          kind: 'docs', purpose: 'ocr', maxTokens: 3000, temperature: 0,
          system: 'Transcribe the printed text on this book page exactly, in reading order. Keep paragraph breaks. Output only the text. If there is no text, output nothing.',
          messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img } }, { type: 'text', text: 'Transcribe this page.' }] }],
        });
        await replacePageText(d, page, text.trim());
        d = { ...d, needsOcr: d.needsOcr.filter((n) => n !== page) };
      }
    } catch (e) { setErr(e); } finally { setBusy(null); }
  };

  return (
    <div className="list-item" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div className="grow" style={{ minWidth: 220 }}>
        <div><b>{d.title}</b> {d.author && <span className="muted small">— {d.author}</span>}</div>
        <div className="row wrap tiny faint" style={{ marginTop: 2 }}>
          <span className="tag">{d.format.toUpperCase()}</span>
          <select className="select" style={{ width: 'auto', minHeight: 22, padding: '0 4px', fontSize: '1em' }} value={d.sourceType} onChange={(e) => void updateDoc(d, { sourceType: e.target.value })} aria-label={t('libSourceType')}>
            {['book', 'paper', 'notes', 'article', 'transcript'].map((x) => <option key={x} value={x}>{t(`st_${x}` as 'st_book')}</option>)}
          </select>
          <span>{d.hasPageLabels ? t('libPages', { n: d.pageCount }) : t('libSections', { n: d.pageCount })}</span>
          <span>{t('libPassages', { n: d.chunkCount })}</span>
          {cat && <span className="tag accent">{t('libMatched', { x: cat.title })}</span>}
          {d.embedded && <span className="tag ok">{t('libSemanticOn')}</span>}
          {!!d.needsOcr.length && <span className="tag warn">{t('libOcr', { n: d.needsOcr.length })}</span>}
          <span>{fmtDate(d.createdAt, s.lang)}</span>
        </div>
        {!d.hasPageLabels && <div className="tiny faint">{t('libNoPages')}</div>}
        {busy && <div className="tiny mono">{busy}</div>}
        <ErrorNote error={err} />
      </div>
      <div className="row wrap">
        <button className="btn sm" onClick={() => go('reader', `${d.id}@1`)}><BookOpen />{t('open')}</button>
        {!d.embedded && <button className="btn sm" disabled={!!busy} onClick={() => void embed()} title={`${t('libVectorsNote')} (${EMBED_MODEL})`}><Sparkles />{t('libBuildVectors')}</button>}
        {!!d.needsOcr.length && d.format === 'pdf' && <button className="btn sm" disabled={!!busy} onClick={() => void ocr()} title={t('libOcrNote')}><ScanText />{t('libOcrRun')}</button>}
        <button className="btn sm ghost danger icon" title={t('delete')} onClick={async () => { if (confirm(t('areYouSure'))) await deleteDoc(d.id); }}><Trash2 /></button>
      </div>
    </div>
  );
}

function AskLibrary({ lang, disabled }: { lang: 'tr' | 'en'; disabled: boolean }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [compare, setCompare] = useState(false);
  const [answer, setAnswer] = useState('');
  const [ret, setRet] = useState<Retrieval | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const ctrl = useRef<AbortController | null>(null);
  const run = async () => {
    if (!q.trim() || busy) return;
    setBusy(true); setError(null); setAnswer(''); setRet(null);
    ctrl.current = new AbortController();
    try {
      const r = await answerFromLibrary(q.trim(), [], lang, { compare, onText: setAnswer, signal: ctrl.current.signal });
      setAnswer(r.text); setRet(r.retrieval);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const used = ret?.passages.filter((p) => answer.includes(`[S${p.n}]`)) ?? [];
  return (
    <div className="panel">
      <div className="panel-h"><Sparkles size={16} /> {t('libAsk')}<span className="spacer" />{ret && <span className="tiny faint mono">{ret.method.join(' + ')}</span>}</div>
      <div className="panel-b col">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="grow"><Composer value={q} onChange={setQ} onSubmit={() => void run()} placeholder={t('libAskPlaceholder')} disabled={disabled} /></div>
          {busy ? <button className="btn icon" onClick={() => ctrl.current?.abort()} aria-label={t('stop')}><Square /></button> : <button className="btn primary icon" disabled={disabled || !q.trim()} onClick={() => void run()} aria-label={t('send')}><Send /></button>}
        </div>
        <Check checked={compare} onChange={setCompare}><GitCompare size={14} /> {t('libCompare')}</Check>
        {ret && !ret.sufficient && <div className="notice warn small">{t('libInsufficient')}</div>}
        {answer && <div className="msg assistant"><MessageBody text={answer} sources={used.map((p) => ({ n: p.n, label: citeLabel(p), chunkId: p.chunk.id, docId: p.doc.id, pageIndex: p.chunk.pageIndex }))} /></div>}
        <ErrorNote error={error} />
      </div>
    </div>
  );
}
