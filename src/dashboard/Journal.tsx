import { useCallback, useEffect, useState } from 'react';
import { Trash2, Lock } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { all, del, put, uid } from '../core/db';
import { Seg, toast } from '../ui/kit';
import type { JournalRec } from './Dashboard';

/** Personal journal: encrypted, local only, never sent to any AI provider. */
export function Journal() {
  const t = useT();
  const s = useSettings();
  const [items, setItems] = useState<JournalRec[]>([]);
  const [kind, setKind] = useState<JournalRec['kind']>('entry');
  const [text, setText] = useState('');
  const [situation, setSituation] = useState('');
  const [thought, setThought] = useState('');
  const [stress, setStress] = useState(5);

  const load = useCallback(async () => setItems((await all<JournalRec>('journal')).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))), []);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!text.trim() && !situation.trim()) return;
    await put<JournalRec>('journal', { id: uid(), kind, text: text.trim(), ...(kind !== 'entry' ? { situation: situation.trim(), thought: thought.trim() } : {}), ...(kind === 'stress' ? { stress } : {}) });
    setText(''); setSituation(''); setThought('');
    toast(t('save') + ' ✓');
    void load();
  };

  return (
    <div className="page narrow">
      <div className="notice small row" style={{ marginBottom: 12 }}><Lock size={14} /><span>{t('jLocal')}</span></div>
      <div className="panel">
        <div className="panel-h">{t('jNew')}<span className="spacer" />
          <Seg value={kind} onChange={setKind} options={[{ v: 'entry', label: t('navJournal') }, { v: 'stress', label: t('jStress') }, { v: 'examine', label: t('jExamine') }]} />
        </div>
        <div className="panel-b col">
          {kind !== 'entry' && (
            <>
              <label className="field">{t('jSituation')}<input className="input" value={situation} onChange={(e) => setSituation(e.target.value)} /></label>
              <label className="field">{t('jThought')}<input className="input" value={thought} onChange={(e) => setThought(e.target.value)} /></label>
            </>
          )}
          {kind === 'stress' && (
            <label className="field">{t('jStressLevel')} <span className="mono" style={{ color: 'var(--text)' }}>{stress}</span>
              <input type="range" min={0} max={10} value={stress} onChange={(e) => setStress(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
            </label>
          )}
          <textarea className="textarea" rows={6} placeholder={t('jPlaceholder')} value={text} onChange={(e) => setText(e.target.value)} />
          <div><button className="btn primary" onClick={() => void save()}>{t('save')}</button></div>
        </div>
      </div>
      <div className="section-title">{t('navJournal')}</div>
      <div className="col" style={{ gap: 10 }}>
        {!items.length && <div className="empty">{t('none')}</div>}
        {items.map((j) => (
          <div key={j.id} className="panel">
            <div className="panel-h" style={{ fontWeight: 400 }}>
              <span className="tag">{j.kind === 'entry' ? t('navJournal') : j.kind === 'stress' ? t('jStress') : t('jExamine')}</span>
              {j.stress !== undefined && <span className="mono small">{t('jStressLevel')}: {j.stress}</span>}
              <span className="spacer" /><span className="tiny faint">{fmtDate(j.createdAt, s.lang, true)}</span>
              <button className="btn sm ghost icon danger" onClick={async () => { if (confirm(t('areYouSure'))) { await del('journal', j.id); void load(); } }} aria-label={t('delete')}><Trash2 /></button>
            </div>
            <div className="panel-b" style={{ whiteSpace: 'pre-wrap' }}>
              {j.situation && <div><span className="faint small">{t('jSituation')}: </span>{j.situation}</div>}
              {j.thought && <div><span className="faint small">{t('jThought')}: </span>{j.thought}</div>}
              {j.text && <div style={{ marginTop: j.situation ? 6 : 0 }}>{j.text}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
