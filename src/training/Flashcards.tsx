import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { addCards, deleteCard, gradeCard, listCards, type CardRec, type Grade } from '../core/srs';

/** Active recall with spaced repetition. No streaks, no guilt mechanics. */
export function Flashcards() {
  const t = useT();
  const s = useSettings();
  const [cards, setCards] = useState<CardRec[]>([]);
  const [show, setShow] = useState(false);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const load = useCallback(async () => setCards(await listCards()), []);
  useEffect(() => { void load(); }, [load]);
  const due = cards.filter((c) => c.due <= Date.now());
  const cur = due[0];

  const grade = async (g: Grade) => { if (!cur) return; await gradeCard(cur, g); setShow(false); void load(); };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === ' ') { e.preventDefault(); setShow(true); }
      if (show && ['1', '2', '3', '4'].includes(e.key)) void grade((['again', 'hard', 'good', 'easy'] as const)[Number(e.key) - 1]);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  return (
    <div className="page narrow">
      <div className="row" style={{ marginBottom: 12 }}><span className="mono">{t('fcDue', { n: due.length })}</span></div>
      <div className="panel" style={{ minHeight: 220 }}>
        {cur ? (
          <div className="panel-b col" style={{ gap: 14, padding: 24 }}>
            <div className="tiny faint">{cur.source}</div>
            <div style={{ fontSize: '1.2em' }}>{cur.front}</div>
            {show ? (
              <>
                <div className="divider" />
                <div style={{ whiteSpace: 'pre-wrap' }}>{cur.back}</div>
                <div className="row wrap">
                  <button className="btn" onClick={() => void grade('again')}>1 · {t('fcAgain')}</button>
                  <button className="btn" onClick={() => void grade('hard')}>2 · {t('fcHard')}</button>
                  <button className="btn primary" onClick={() => void grade('good')}>3 · {t('fcGood')}</button>
                  <button className="btn" onClick={() => void grade('easy')}>4 · {t('fcEasy')}</button>
                </div>
              </>
            ) : <div><button className="btn primary" onClick={() => setShow(true)}>{t('fcShow')} <span className="kbd">Space</span></button></div>}
          </div>
        ) : <div className="empty">{t('fcDone')}</div>}
      </div>
      <div className="section-title">{t('fcNew')}</div>
      <div className="panel"><div className="panel-b col">
        <input className="input" placeholder={t('fcFront')} value={front} onChange={(e) => setFront(e.target.value)} />
        <textarea className="textarea" rows={2} placeholder={t('fcBack')} value={back} onChange={(e) => setBack(e.target.value)} />
        <div><button className="btn" disabled={!front.trim() || !back.trim()} onClick={async () => { await addCards([{ front: front.trim(), back: back.trim(), source: 'manual' }]); setFront(''); setBack(''); void load(); }}><Plus />{t('add')}</button></div>
      </div></div>
      <div className="section-title"><button className="btn sm ghost" onClick={() => setListOpen((x) => !x)}>{t('fcAll', { n: cards.length })}</button></div>
      {listOpen && (
        <div className="panel"><div className="list">
          {cards.map((c) => (
            <div key={c.id} className="list-item">
              <div className="grow small"><b>{c.front}</b><div className="muted">{c.back}</div></div>
              <span className="tiny faint mono">{fmtDate(c.due, s.lang)}</span>
              <button className="btn sm ghost icon danger" onClick={async () => { await deleteCard(c.id); void load(); }} aria-label={t('delete')}><Trash2 /></button>
            </div>
          ))}
        </div></div>
      )}
    </div>
  );
}
