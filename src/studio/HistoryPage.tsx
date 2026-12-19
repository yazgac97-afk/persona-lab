import { useCallback, useEffect, useState } from 'react';
import { Trash2, FileText, Download } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { download, Seg } from '../ui/kit';
import { go } from '../ui/routes';
import { deleteConversation, listConversations, listReports, messagesOf, transcript, type ConversationRec, type ReportRec } from './conversations';
import { ReportEditor } from './ReportEditor';

export function HistoryPage() {
  const t = useT();
  const s = useSettings();
  const [tab, setTab] = useState<'conv' | 'rep'>('conv');
  const [convs, setConvs] = useState<ConversationRec[]>([]);
  const [reports, setReports] = useState<ReportRec[]>([]);
  const [open, setOpen] = useState<ReportRec | null>(null);
  const load = useCallback(async () => { setConvs(await listConversations()); setReports(await listReports()); }, []);
  useEffect(() => { void load(); }, [load]);

  const exportConv = async (c: ConversationRec) => {
    const msgs = await messagesOf(c.id);
    download(`persona-lab-${c.createdAt ? new Date(c.createdAt).toISOString().slice(0, 10) : 'conversation'}.txt`, `${c.title}\n\n${transcript(msgs)}`, 'text/plain');
  };

  return (
    <div className="page">
      <div style={{ marginBottom: 12 }}><Seg value={tab} onChange={setTab} options={[{ v: 'conv', label: `${t('histConversations')} (${convs.length})` }, { v: 'rep', label: `${t('histReports')} (${reports.length})` }]} /></div>
      <div className="panel"><div className="list">
        {tab === 'conv' && (convs.length ? convs.map((c) => (
          <div key={c.id} className="list-item">
            <div className="grow clickable" style={{ cursor: 'pointer' }} onClick={() => go('studio', c.id)}>
              <div>{c.title || '—'}</div>
              <div className="tiny faint">{fmtDate(c.createdAt, s.lang, true)}{c.reportId ? ' · ' + t('reportTitle') : ''}</div>
            </div>
            <button className="btn sm ghost icon" onClick={() => void exportConv(c)} aria-label={t('export')} title={t('export')}><Download /></button>
            <button className="btn sm ghost icon danger" onClick={async () => { if (confirm(t('areYouSure'))) { await deleteConversation(c.id); void load(); } }} aria-label={t('delete')}><Trash2 /></button>
          </div>
        )) : <div className="empty">{t('none')}</div>)}
        {tab === 'rep' && (reports.length ? reports.map((r) => (
          <div key={r.id} className="list-item clickable" onClick={() => setOpen(r)}>
            <FileText size={16} /><div className="grow"><div>{r.title || '—'}</div><div className="tiny faint">{r.topics.slice(0, 4).join(' · ')}</div></div>
            <span className="tiny faint">{fmtDate(r.createdAt, s.lang)}</span>
          </div>
        )) : <div className="empty">{t('none')}</div>)}
      </div></div>
      {open && <ReportEditor report={open} lang={s.lang} readOnlyMemory onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void load(); }} />}
    </div>
  );
}
