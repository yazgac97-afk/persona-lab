import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lightbulb, ListChecks, Layers, GitCompare, Bookmark, Dumbbell, Send, ArrowLeft } from 'lucide-react';
import { useT } from '../i18n';
import { useSettings } from '../core/settings';
import { askJson, stream } from '../core/ai';
import { put, uid } from '../core/db';
import { addCards } from '../core/srs';
import { Composer, ErrorNote, toast } from '../ui/kit';
import { go } from '../ui/routes';
import { docs, pagesOf, retrieve, sourcesBlock, citeLabel, LIBRARY_RULES, type DocRec, type PageRec, type Passage } from './library';
import { chapterAt } from './chunk';
import { MessageBody } from '../studio/MessageBody';

type Tool = 'explain' | 'quiz' | 'cards' | 'compare' | 'concept' | 'exercise' | 'ask';
interface Quiz { q: string; options: string[]; answer: number; why: string }

export function Reader({ arg }: { arg?: string }) {
  const t = useT();
  const s = useSettings();
  const [docId, pageArg] = (arg ?? '').split('@');
  const [doc, setDoc] = useState<DocRec | null>(null);
  const [pages, setPages] = useState<PageRec[]>([]);
  const [idx, setIdx] = useState(Math.max(0, Number(pageArg || 1) - 1));
  const [sel, setSel] = useState('');
  const [out, setOut] = useState('');
  const [outSources, setOutSources] = useState<Passage[]>([]);
  const [quiz, setQuiz] = useState<Quiz[] | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [question, setQuestion] = useState('');
  const [sideW, setSideW] = useState(380);
  const textRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      setDoc((await docs()).get(docId) ?? null);
      setPages(await pagesOf(docId));
    })();
  }, [docId]);
  useEffect(() => { setIdx(Math.max(0, Number(pageArg || 1) - 1)); }, [pageArg]);
  useEffect(() => { textRef.current?.scrollTo({ top: 0 }); }, [idx]);

  useEffect(() => {
    const h = () => {
      const x = window.getSelection();
      if (x && textRef.current && x.anchorNode && textRef.current.contains(x.anchorNode)) {
        const v = x.toString().trim();
        if (v) setSel(v.slice(0, 4000));
      }
    };
    document.addEventListener('selectionchange', h);
    return () => document.removeEventListener('selectionchange', h);
  }, []);

  if (!doc) return <div className="page"><div className="empty">{t('loading')}</div></div>;
  const page = pages[idx];
  const chapter = page ? chapterAt([...doc.chapters].sort((a, b) => a.startIndex - b.startIndex), page.page) : null;
  const where = [doc.title, chapter, doc.hasPageLabels && page?.label ? `p. ${page.label}` : null].filter(Boolean).join(' · ');
  const langName = s.lang === 'tr' ? 'natural Turkish' : 'English';

  const run = async (tool: Tool) => {
    const passage = sel || (tool === 'ask' ? page?.text.slice(0, 3000) ?? '' : '');
    if (!passage && tool !== 'ask') { toast(t('rdNoSelection')); return; }
    setBusy(true); setError(null); setOut(''); setOutSources([]); setQuiz(null); setChecked(false);
    const ctx = `Source: ${where}\n\nPassage:\n"""${passage}"""`;
    try {
      if (tool === 'quiz') {
        const q = await askJson<Quiz[]>({ kind: 'docs', purpose: 'quiz', maxTokens: 1800, system: `Write 4 multiple-choice questions in ${langName} that test understanding of the passage (not trivia). JSON array: [{"q":"...","options":["...","...","...","..."],"answer":0,"why":"..."}]. Only use what the passage supports.`, messages: [{ role: 'user', content: ctx }] });
        setQuiz(q.filter((x) => x && Array.isArray(x.options))); setAnswers([]);
      } else if (tool === 'cards') {
        const cards = await askJson<{ front: string; back: string }[]>({ kind: 'docs', purpose: 'cards', maxTokens: 1500, system: `Make 3–6 active-recall flashcards in ${langName} from the passage. Each front is a question, each back a short answer. JSON array of {"front","back"}. Only facts the passage supports.`, messages: [{ role: 'user', content: ctx }] });
        const good = cards.filter((c) => c?.front && c?.back);
        await addCards(good.map((c) => ({ ...c, source: where })));
        setOut(t('rdCardsAdded', { n: good.length }) + '\n\n' + good.map((c) => `• ${c.front} — ${c.back}`).join('\n'));
      } else if (tool === 'concept') {
        const c = await askJson<{ name: string; summary: string }>({ kind: 'docs', purpose: 'concept', maxTokens: 500, system: `Name the main concept in the passage and summarise it in 2–3 sentences in ${langName}, in your own words. JSON {"name","summary"}.`, messages: [{ role: 'user', content: ctx }] });
        await put('concepts', { id: uid(), name: c.name, summary: c.summary, source: where, docId: doc.id, page: page?.page });
        setOut(`${t('rdConceptSaved')}\n\n${c.name}\n${c.summary}`);
      } else {
        let sys = '';
        let user = ctx;
        let passages: Passage[] = [];
        if (tool === 'explain') sys = `Explain the passage in ${langName} with a concrete everyday example. Say whether the idea is established evidence, a clinical hypothesis, theory or popular psychology if that is clear. Paraphrase; do not quote at length.`;
        if (tool === 'exercise') sys = `Design one short, safe, practical exercise in ${langName} inspired by the concept in the passage: purpose, steps, how to reflect afterwards. Original wording; not a clinical intervention.`;
        if (tool === 'compare' || tool === 'ask') {
          const r = await retrieve(tool === 'ask' ? question || passage.slice(0, 400) : passage.slice(0, 600), { k: 6 });
          passages = r.passages.filter((p) => p.doc.id !== doc.id || tool === 'ask');
          sys = `${tool === 'compare' ? `Compare how the theories/authors in the library treat the idea in the selected passage. Organise by agreements and differences.` : `Answer the user's question about the passage.`} Reply in ${langName}.\n\n${LIBRARY_RULES}\n\nRetrieved passages:\n\n${sourcesBlock(passages)}`;
          if (tool === 'ask') user = `${ctx}\n\nQuestion: ${question}`;
        }
        setOutSources(passages);
        await stream({ kind: 'docs', purpose: `reader-${tool}`, maxTokens: 1800, system: sys, messages: [{ role: 'user', content: user }], onText: (_d, full) => setOut(full) });
      }
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  const startDrag = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = sideW;
    const move = (ev: PointerEvent) => setSideW(Math.min(720, Math.max(280, w0 - (ev.clientX - x0))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const tools: { id: Tool; icon: typeof Lightbulb; label: string }[] = [
    { id: 'explain', icon: Lightbulb, label: t('rdExplain') },
    { id: 'quiz', icon: ListChecks, label: t('rdQuiz') },
    { id: 'cards', icon: Layers, label: t('rdCards') },
    { id: 'compare', icon: GitCompare, label: t('rdCompare') },
    { id: 'concept', icon: Bookmark, label: t('rdConcept') },
    { id: 'exercise', icon: Dumbbell, label: t('rdExercise') },
  ];
  const used = outSources.filter((p) => out.includes(`[S${p.n}]`));

  return (
    <div className="reader" style={{ ['--side-w' as string]: `${sideW}px` }}>
      <div className="reader-text" ref={textRef}>
        <div className="row wrap" style={{ maxWidth: 760, margin: '0 auto 14px' }}>
          <button className="btn sm ghost" onClick={() => go('library')}><ArrowLeft />{t('navLibrary')}</button>
          <span className="grow muted small" style={{ minWidth: 120 }}>{where}</span>
          <button className="btn sm icon" disabled={idx <= 0} onClick={() => go('reader', `${doc.id}@${idx}`)} aria-label="prev"><ChevronLeft /></button>
          <select className="select" style={{ width: 'auto' }} value={idx} onChange={(e) => go('reader', `${doc.id}@${Number(e.target.value) + 1}`)} aria-label={doc.hasPageLabels ? t('readerPage') : t('readerSection')}>
            {pages.map((p, i) => <option key={p.id} value={i}>{doc.hasPageLabels ? `${t('readerPage')} ${p.label ?? p.page}` : `${t('readerSection')} ${p.page}`}</option>)}
          </select>
          <button className="btn sm icon" disabled={idx >= pages.length - 1} onClick={() => go('reader', `${doc.id}@${idx + 2}`)} aria-label="next"><ChevronRight /></button>
        </div>
        <article className="reader-page" lang={s.lang}>{page?.text || '—'}</article>
      </div>
      <div className="splitter" onPointerDown={startDrag} role="separator" aria-orientation="vertical" />
      <aside className="reader-side">
        <div className="panel-b col" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="tiny faint">{t('rdSelection')}</div>
          {sel ? <div className="selection-box">{sel}</div> : <div className="tiny faint">{t('readerSelectHint')}</div>}
          <div className="row wrap">
            {tools.map((x) => { const I = x.icon; return <button key={x.id} className="btn sm" disabled={busy} onClick={() => void run(x.id)}><I />{x.label}</button>; })}
          </div>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="grow"><Composer value={question} onChange={setQuestion} onSubmit={() => void run('ask')} placeholder={t('rdAsk')} /></div>
            <button className="btn primary icon" disabled={busy || !question.trim()} onClick={() => void run('ask')} aria-label={t('send')}><Send /></button>
          </div>
        </div>
        <div className="panel-b" style={{ overflowY: 'auto', flex: 1 }}>
          {busy && !out && <span className="typing"><i /><i /><i /></span>}
          {out && <div className="msg assistant"><MessageBody text={out} sources={used.map((p) => ({ n: p.n, label: citeLabel(p), chunkId: p.chunk.id, docId: p.doc.id, pageIndex: p.chunk.pageIndex }))} /></div>}
          {quiz && (
            <div className="col" style={{ gap: 14 }}>
              {quiz.map((q, i) => (
                <div key={i} className="col" style={{ gap: 4 }}>
                  <b>{i + 1}. {q.q}</b>
                  {q.options.map((o, j) => {
                    const mark = checked ? (j === q.answer ? ' ✓' : answers[i] === j ? ' ✗' : '') : '';
                    return <label key={j} className="check"><input type="radio" name={`q${i}`} checked={answers[i] === j} onChange={() => { const a = [...answers]; a[i] = j; setAnswers(a); }} />{o}{mark}</label>;
                  })}
                  {checked && <div className="small muted">{q.why}</div>}
                </div>
              ))}
              {!checked ? <button className="btn sm primary" onClick={() => setChecked(true)}>{t('quizCheck')}</button> : <div className="mono">{t('quizScore', { n: quiz.filter((q, i) => answers[i] === q.answer).length, x: quiz.length })}</div>}
            </div>
          )}
          <ErrorNote error={error} />
        </div>
      </aside>
    </div>
  );
}
