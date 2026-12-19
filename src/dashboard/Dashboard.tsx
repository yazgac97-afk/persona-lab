import { useCallback, useEffect, useState } from 'react';
import { Check as CheckIcon, X, Pencil, Trash2, Plus, Target } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { all, count, del, put, uid, type Rec } from '../core/db';
import { native } from '../platform/native';
import { Spark, toast } from '../ui/kit';
import { go } from '../ui/routes';
import { listConversations, listReports, type ConversationRec, type ReportRec } from '../studio/conversations';
import { fold } from '../library/text';

export interface MoodRec extends Rec { score: number; emotions: string[]; note: string }
export interface GoalRec extends Rec { text: string; done: boolean }
export interface ObservationRec extends Rec { text: string; status: 'proposed' | 'confirmed' | 'rejected'; source: string }
export interface JournalRec extends Rec { text: string; kind: 'entry' | 'stress' | 'examine'; situation?: string; thought?: string; stress?: number }

export function Dashboard() {
  const t = useT();
  const s = useSettings();
  const [moods, setMoods] = useState<MoodRec[]>([]);
  const [goals, setGoals] = useState<GoalRec[]>([]);
  const [obs, setObs] = useState<ObservationRec[]>([]);
  const [convs, setConvs] = useState<ConversationRec[]>([]);
  const [reports, setReports] = useState<ReportRec[]>([]);
  const [journal, setJournal] = useState<JournalRec[]>([]);
  const [lib, setLib] = useState({ docs: 0, chunks: 0 });
  const [hasKey, setHasKey] = useState(true);
  const [score, setScore] = useState(6);
  const [emo, setEmo] = useState('');
  const [note, setNote] = useState('');
  const [goal, setGoal] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const load = useCallback(async () => {
    setMoods((await all<MoodRec>('moods')).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)));
    setGoals((await all<GoalRec>('goals')).sort((a, b) => Number(a.done) - Number(b.done)));
    setObs((await all<ObservationRec>('observations')).filter((o) => o.status !== 'rejected').sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)));
    setConvs((await listConversations()).slice(0, 6));
    setReports(await listReports());
    setJournal(await all<JournalRec>('journal'));
    setLib({ docs: await count('docs'), chunks: await count('chunks') });
    setHasKey((await native().secretStatus('anthropic')).present);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const saveMood = async () => {
    await put<MoodRec>('moods', { id: uid(), score, emotions: emo.split(/[,;]/).map((x) => x.trim()).filter(Boolean), note: note.trim() });
    setEmo(''); setNote('');
    toast(t('save') + ' ✓');
    void load();
  };

  // emotion vocabulary: words the user themselves used in check-ins and session reports
  const vocab = new Map<string, number>();
  for (const m of moods) for (const e of m.emotions) vocab.set(e.toLocaleLowerCase(s.lang === 'tr' ? 'tr-TR' : 'en-US'), (vocab.get(e.toLocaleLowerCase()) ?? 0) + 1);
  for (const r of reports) for (const e of r.emotions) { const k = e.toLocaleLowerCase(s.lang === 'tr' ? 'tr-TR' : 'en-US'); vocab.set(k, (vocab.get(k) ?? 0) + 1); }
  // recurring themes: report topics that came up in more than one session
  const topicCount = new Map<string, { label: string; n: number }>();
  for (const r of reports) for (const tp of new Set(r.topics.map((x) => fold(x)))) { const label = r.topics.find((x) => fold(x) === tp) ?? tp; topicCount.set(tp, { label, n: (topicCount.get(tp)?.n ?? 0) + 1 }); }
  const themes = [...topicCount.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 10);
  const insights = reports.flatMap((r) => r.takeaways.map((x) => ({ x, at: r.createdAt }))).slice(0, 8);
  const weekAgo = Date.now() - 7 * 86_400_000;
  const weekSessions = reports.filter((r) => (r.createdAt ?? 0) > weekAgo).length;
  const weekJournal = journal.filter((j) => (j.createdAt ?? 0) > weekAgo).length;
  const weekMoods = moods.filter((m) => (m.createdAt ?? 0) > weekAgo);
  const avg = weekMoods.length ? weekMoods.reduce((a, m) => a + m.score, 0) / weekMoods.length : null;

  return (
    <div className="page">
      {!s.onboarded && null}
      {!hasKey && (
        <div className="notice warn" style={{ marginBottom: 14 }}>
          <b>{t('noKeyTitle')}</b><div className="small">{t('noKeyBody')}</div>
          <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => go('settings')}>{t('goSettings')}</button></div>
        </div>
      )}
      <div className="grid two">
        <div className="panel">
          <div className="panel-h">{t('dashCheckin')}</div>
          <div className="panel-b col">
            <label className="field">{t('dashMoodScale')} <span className="mono" style={{ color: 'var(--text)' }}>{score}</span>
              <input type="range" min={1} max={10} value={score} onChange={(e) => setScore(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
            </label>
            <label className="field">{t('dashEmotions')}<input className="input" value={emo} onChange={(e) => setEmo(e.target.value)} /></label>
            <label className="field">{t('dashNote')}<input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div><button className="btn primary" onClick={() => void saveMood()}>{t('dashSaveCheckin')}</button></div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-h">{t('dashMoodTimeline')}<span className="spacer" />{avg !== null && <span className="mono small muted">7d ⌀ {avg.toFixed(1)}</span>}</div>
          <div className="panel-b"><Spark points={moods.slice(-60).map((m) => ({ t: m.createdAt ?? 0, v: m.score }))} lang={s.lang} /></div>
        </div>

        <div className="panel">
          <div className="panel-h">{t('dashWeekly')}</div>
          <div className="panel-b col">
            <div className="muted">{t('dashWeekSessions', { n: weekSessions, x: weekJournal })}</div>
            <div className="row wrap">
              <div className="col" style={{ gap: 0 }}><span className="kpi">{lib.docs}</span><span className="tiny faint">{t('dashLibrary')}</span></div>
              <div className="col" style={{ gap: 0, marginLeft: 24 }}><span className="kpi">{reports.length}</span><span className="tiny faint">{t('histReports')}</span></div>
              <div className="col" style={{ gap: 0, marginLeft: 24 }}><span className="kpi">{journal.length}</span><span className="tiny faint">{t('navJournal')}</span></div>
            </div>
            <div className="tiny faint">{t('dashLibraryStat', { n: lib.docs, x: lib.chunks })}</div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-h"><Target size={16} /> {t('dashGoals')}</div>
          <div className="list">
            {goals.map((g) => (
              <div key={g.id} className="list-item">
                <input type="checkbox" checked={g.done} onChange={async (e) => { await put('goals', { ...g, done: e.target.checked }); void load(); }} style={{ accentColor: 'var(--accent)' }} />
                <span className="grow" style={g.done ? { textDecoration: 'line-through', color: 'var(--text3)' } : undefined}>{g.text}</span>
                <button className="btn sm ghost icon" onClick={async () => { await del('goals', g.id); void load(); }} aria-label={t('delete')}><Trash2 /></button>
              </div>
            ))}
          </div>
          <div className="panel-b row">
            <input className="input" placeholder={t('dashGoalAdd')} value={goal} onChange={(e) => setGoal(e.target.value)} onKeyDown={async (e) => { if (e.key === 'Enter' && goal.trim()) { await put<GoalRec>('goals', { id: uid(), text: goal.trim(), done: false }); setGoal(''); void load(); } }} />
            <button className="btn icon" disabled={!goal.trim()} onClick={async () => { await put<GoalRec>('goals', { id: uid(), text: goal.trim(), done: false }); setGoal(''); void load(); }} aria-label={t('add')}><Plus /></button>
          </div>
        </div>

        <div className="panel">
          <div className="panel-h">{t('dashObservations')}</div>
          <div className="panel-b tiny faint" style={{ paddingBottom: 0 }}>{t('dashObsNote')}</div>
          <div className="list">
            {!obs.length && <div className="empty small">{t('none')}</div>}
            {obs.map((o) => (
              <div key={o.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <span className={`tag ${o.status === 'confirmed' ? 'ok' : ''}`}>{t(o.status)}</span>
                {editing === o.id ? (
                  <input className="input grow" value={editText} autoFocus onChange={(e) => setEditText(e.target.value)} onKeyDown={async (e) => { if (e.key === 'Enter') { await put('observations', { ...o, text: editText }); setEditing(null); void load(); } }} />
                ) : <span className="grow small">{o.text}</span>}
                <button className="btn sm ghost icon" title={t('confirm')} onClick={async () => { await put('observations', { ...o, status: 'confirmed' }); void load(); }}><CheckIcon /></button>
                <button className="btn sm ghost icon" title={t('edit')} onClick={() => { setEditing(o.id); setEditText(o.text); }}><Pencil /></button>
                <button className="btn sm ghost icon" title={t('reject')} onClick={async () => { await put('observations', { ...o, status: 'rejected' }); void load(); }}><X /></button>
                <button className="btn sm ghost icon danger" title={t('delete')} onClick={async () => { await del('observations', o.id); void load(); }}><Trash2 /></button>
              </div>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="panel-h">{t('dashRecent')}</div>
          <div className="list">
            {!convs.length && <div className="empty small">{t('none')}</div>}
            {convs.map((c) => (
              <div key={c.id} className="list-item clickable" onClick={() => go('studio', c.id)}>
                <span className="grow">{c.title || '—'}</span><span className="tiny faint">{fmtDate(c.updatedAt, s.lang, true)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="panel-h">{t('dashVocab')}</div>
          <div className="panel-b row wrap">
            {!vocab.size && <span className="faint small">{t('none')}</span>}
            {[...vocab.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([w, n]) => <span key={w} className="tag">{w}{n > 1 && <span className="mono faint"> ×{n}</span>}</span>)}
          </div>
        </div>

        <div className="panel">
          <div className="panel-h">{t('dashThemes')} / {t('dashInsights')}</div>
          <div className="panel-b col">
            <div className="row wrap">{themes.length ? themes.map((x) => <span key={x.label} className="tag accent">{x.label} <span className="mono">×{x.n}</span></span>) : <span className="faint small">{t('none')}</span>}</div>
            <div className="divider" />
            {insights.length ? insights.map((x, i) => <div key={i} className="small">• {x.x} <span className="tiny faint">{fmtDate(x.at, s.lang)}</span></div>) : <span className="faint small">{t('none')}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
