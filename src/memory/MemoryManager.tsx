import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Download, Pencil, Save } from 'lucide-react';
import { useT, fmtDate } from '../i18n';
import { useSettings } from '../core/settings';
import { download } from '../ui/kit';
import { CATEGORIES, deleteMemory, exportMemories, listMemories, saveMemory, type MemoryRec, type MemoryScope, type Privacy } from './memory';

export function MemoryManager() {
  const t = useT();
  const s = useSettings();
  const [list, setList] = useState<MemoryRec[]>([]);
  const [filter, setFilter] = useState<'all' | MemoryScope>('all');
  const [edit, setEdit] = useState<Partial<MemoryRec> | null>(null);

  const load = useCallback(async () => setList(await listMemories()), []);
  useEffect(() => { void load(); }, [load]);

  const shown = list.filter((m) => filter === 'all' || m.scope === filter);

  return (
    <div className="page">
      <div className="notice small" style={{ marginBottom: 12 }}>{t('memNote')}</div>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <select className="select" style={{ width: 'auto' }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">—</option>
          {(['studio', 'character', 'global'] as const).map((x) => <option key={x} value={x}>{t(`scope_${x}`)}</option>)}
        </select>
        <span className="spacer" />
        <button className="btn" onClick={() => download(`persona-lab-memories-${new Date().toISOString().slice(0, 10)}.json`, exportMemories(list))}><Download />{t('memExportAll')}</button>
        <button className="btn primary" onClick={() => setEdit({ scope: 'studio', category: 'context', privacy: 'normal', enabled: true, status: 'confirmed', content: '' })}><Plus />{t('memAdd')}</button>
      </div>
      {edit && (
        <div className="panel" style={{ marginBottom: 12 }}>
          <div className="panel-b col">
            <textarea className="textarea" rows={3} value={edit.content ?? ''} onChange={(e) => setEdit({ ...edit, content: e.target.value })} autoFocus />
            <div className="row wrap">
              <label className="field">{t('memScope')}<select className="select" value={edit.scope} onChange={(e) => setEdit({ ...edit, scope: e.target.value as MemoryScope })}>{(['studio', 'character', 'global'] as const).map((x) => <option key={x} value={x}>{t(`scope_${x}`)}</option>)}</select></label>
              <label className="field">{t('memCategory')}<select className="select" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value as MemoryRec['category'] })}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat_${c}`)}</option>)}</select></label>
              <label className="field">{t('memPrivacy')}<select className="select" value={edit.privacy} onChange={(e) => setEdit({ ...edit, privacy: e.target.value as Privacy })}>{(['normal', 'sensitive', 'private'] as const).map((p) => <option key={p} value={p}>{t(`priv_${p}`)}</option>)}</select></label>
            </div>
            <div className="row">
              <button className="btn primary" disabled={!edit.content?.trim()} onClick={async () => { await saveMemory({ ...edit, content: edit.content!, source: edit.source ?? 'manual' }); setEdit(null); void load(); }}><Save />{t('save')}</button>
              <button className="btn" onClick={() => setEdit(null)}>{t('cancel')}</button>
            </div>
          </div>
        </div>
      )}
      <div className="panel">
        <div className="list">
          {!shown.length && <div className="empty">{t('none')}</div>}
          {shown.map((m) => (
            <div key={m.id} className="list-item" style={{ alignItems: 'flex-start', opacity: m.enabled && m.status === 'confirmed' ? 1 : 0.55 }}>
              <div className="grow">
                <div>{m.content}</div>
                <div className="row wrap tiny faint" style={{ marginTop: 3 }}>
                  <span className="tag">{t(`scope_${m.scope}`)}</span>
                  <span className="tag">{t(`cat_${m.category}`)}</span>
                  <span className={`tag ${m.privacy !== 'normal' ? 'warn' : ''}`}>{t(`priv_${m.privacy}`)}</span>
                  <span className={`tag ${m.status === 'confirmed' ? 'ok' : ''}`}>{t(m.status)}</span>
                  <span>{t('memSource')}: {m.source}</span>
                  <span>{t('memCreated')}: {fmtDate(m.createdAt, s.lang)}</span>
                  <span>{t('memUpdated')}: {fmtDate(m.updatedAt, s.lang)}</span>
                </div>
              </div>
              <label className="check small"><input type="checkbox" checked={m.enabled} onChange={async (e) => { await saveMemory({ ...m, enabled: e.target.checked }); void load(); }} />{m.enabled ? t('memEnabled') : t('memDisabled')}</label>
              <button className="btn sm ghost icon" onClick={() => setEdit(m)} aria-label={t('edit')}><Pencil /></button>
              <button className="btn sm ghost icon danger" onClick={async () => { if (confirm(t('areYouSure'))) { await deleteMemory(m.id); void load(); } }} aria-label={t('delete')}><Trash2 /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
