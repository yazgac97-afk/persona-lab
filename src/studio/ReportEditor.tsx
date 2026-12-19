import { useState } from 'react';
import { useT } from '../i18n';
import { Modal, lines } from '../ui/kit';
import { saveReport, type ReportRec } from './conversations';
import { saveMemory } from '../memory/memory';
import { put, uid } from '../core/db';
import type { Lang } from '../core/settings';

/** Editable session report. Nothing is saved until the user presses Save; memories only if ticked. */
export function ReportEditor({ report, onClose, onSaved, readOnlyMemory }: { report: ReportRec; lang: Lang; onClose: () => void; onSaved: (r: ReportRec) => void; readOnlyMemory?: boolean }) {
  const t = useT();
  const [r, setR] = useState(report);
  const [picked, setPicked] = useState<boolean[]>(report.memoryCandidates.map(() => false));
  const [busy, setBusy] = useState(false);

  const area = (key: 'topics' | 'statedConcerns' | 'emotions' | 'questions' | 'exercises' | 'takeaways' | 'observations' | 'sources', label: string, note?: string) => (
    <label className="field">
      <span>{label}{note && <span className="faint"> — {note}</span>}</span>
      <textarea className="textarea" rows={Math.max(2, r[key].length + 1)} value={r[key].join('\n')} onChange={(e) => setR({ ...r, [key]: e.target.value.split('\n') })} />
    </label>
  );

  const save = async () => {
    setBusy(true);
    const clean: ReportRec = { ...r, topics: lines(r.topics.join('\n')), statedConcerns: lines(r.statedConcerns.join('\n')), emotions: lines(r.emotions.join('\n')), questions: lines(r.questions.join('\n')), exercises: lines(r.exercises.join('\n')), takeaways: lines(r.takeaways.join('\n')), observations: lines(r.observations.join('\n')), sources: lines(r.sources.join('\n')) };
    const saved = await saveReport(clean);
    // observations go to the dashboard as *proposed* interpretations for the user to confirm or reject
    for (const o of clean.observations) await put('observations', { id: uid(), text: o, status: 'proposed', source: `report:${saved.id}` });
    for (let i = 0; i < r.memoryCandidates.length; i++) if (picked[i]) await saveMemory({ content: r.memoryCandidates[i], scope: 'studio', category: 'context', source: `session report ${new Date().toISOString().slice(0, 10)}`, status: 'confirmed' });
    setBusy(false);
    onSaved(saved);
  };

  return (
    <Modal wide title={t('reportTitle')} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{t('rDiscard')}</button><button className="btn primary" disabled={busy} onClick={() => void save()}>{t('rSave')}</button></>}>
      <div className="col" style={{ gap: 12 }}>
        <input className="input" value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} />
        <div className="faint tiny">{t('onePerLine')}</div>
        {area('topics', t('rTopics'))}
        {area('statedConcerns', t('rConcerns'))}
        {area('emotions', t('rEmotions'))}
        {!!r.concepts.length && (
          <div className="field"><span>{t('rConcepts')}</span>
            <div className="col">{r.concepts.map((c, i) => (
              <div key={i} className="row" style={{ alignItems: 'flex-start' }}>
                <span className="tag accent">{t(`ev_${c.evidence}` as 'ev_established')}</span>
                <div className="grow"><b>{c.name}</b> <span className="muted small">{c.note}</span></div>
                <button className="btn sm ghost" onClick={() => setR({ ...r, concepts: r.concepts.filter((_, j) => j !== i) })}>{t('delete')}</button>
              </div>
            ))}</div>
          </div>
        )}
        {area('questions', t('rQuestions'))}
        {area('exercises', t('rExercises'))}
        {area('takeaways', t('rTakeaways'))}
        {area('observations', t('rObservations'), t('dashObsNote'))}
        {area('sources', t('rSources'))}
        {!readOnlyMemory && !!r.memoryCandidates.length && (
          <div className="field"><span>{t('rMemory')} <span className="faint">— {t('rMemoryNote')}</span></span>
            {r.memoryCandidates.map((m, i) => (
              <label key={i} className="check"><input type="checkbox" checked={picked[i]} onChange={(e) => setPicked(picked.map((p, j) => (j === i ? e.target.checked : p)))} />{m}</label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
