import { useEffect, useState } from 'react';
import { KeyRound, Trash2, RefreshCw, Download, ShieldCheck, PlugZap } from 'lucide-react';
import { useT } from '../i18n';
import { updateSettings, useSettings, type Theme } from '../core/settings';
import { listModels, monthUsage, testKey, type ModelInfo } from '../core/ai';
import { exportAll, wipeAll } from '../core/db';
import { clearPin, setPin, validPin } from '../core/lock';
import { native, type SecretName } from '../platform/native';
import { download, ErrorNote, Seg, Check, toast } from '../ui/kit';

declare const __APP_VERSION__: string;

export function SettingsPage({ onLock }: { onLock: () => void }) {
  const t = useT();
  const s = useSettings();
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [usage, setUsage] = useState<{ requests: number; usd: number; inputTokens: number; outputTokens: number } | null>(null);
  const [modelErr, setModelErr] = useState<unknown>(null);
  const [pin, setPinInput] = useState('');

  useEffect(() => { void monthUsage().then(setUsage); }, []);
  const loadModels = async () => {
    setModelErr(null);
    try { setModels(await listModels(true)); } catch (e) { setModelErr(e); }
  };
  useEffect(() => { void native().secretStatus('anthropic').then((x) => { if (x.present) void loadModels(); }); }, []);

  const money = (n: number) => `$${n.toFixed(2)}`;

  return (
    <div className="page narrow">
      <div className="section-title">{t('setGeneral')}</div>
      <div className="panel"><div className="panel-b col" style={{ gap: 14 }}>
        <label className="field">{t('setLanguage')}<Seg value={s.lang} onChange={(v) => void updateSettings({ lang: v })} options={[{ v: 'tr', label: 'Türkçe' }, { v: 'en', label: 'English' }]} /></label>
        <label className="field">{t('setTheme')}<Seg value={s.theme} onChange={(v: Theme) => void updateSettings({ theme: v })} options={(['graphite', 'midnight', 'light', 'warm'] as const).map((x) => ({ v: x, label: t(`theme_${x}`) }))} /></label>
        <label className="field">{t('setTextScale')} <span className="mono">{Math.round(s.textScale * 100)}%</span>
          <input type="range" min={0.85} max={1.3} step={0.05} value={s.textScale} onChange={(e) => void updateSettings({ textScale: Number(e.target.value) })} style={{ accentColor: 'var(--accent)' }} />
        </label>
      </div></div>

      <div className="section-title">{t('setProviders')}</div>
      <div className="panel"><div className="panel-b col" style={{ gap: 16 }}>
        <div className="tiny faint row"><ShieldCheck size={14} />{t('setVaultKind', { x: t(`vault_${native().kind}`) })}</div>
        <KeyRow name="anthropic" label={t('setAnthropic')} onChange={() => void loadModels()} test />
        <KeyRow name="elevenlabs" label={t('setEleven')} />
        <div className="divider" />
        <div className="row"><b className="grow small">{t('setModels')}</b><button className="btn sm" onClick={() => void loadModels()}><RefreshCw />{t('setModelsLoad')}</button></div>
        <ErrorNote error={modelErr} />
        {(['modelChat', 'modelDocs'] as const).map((k) => (
          <label key={k} className="field">{k === 'modelChat' ? t('setModelChat') : t('setModelDocs')}
            <select className="select" value={s[k]} onChange={(e) => void updateSettings({ [k]: e.target.value })}>
              <option value="">{t('setModelAuto')}</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.display_name} ({m.id}){m.lifecycle === 'deprecated' ? ' — deprecated' : ''}</option>)}
              {s[k] && !models.some((m) => m.id === s[k]) && <option value={s[k]}>{s[k]}</option>}
            </select>
          </label>
        ))}
      </div></div>

      <div className="section-title">{t('setUsage')}</div>
      <div className="panel"><div className="panel-b col" style={{ gap: 12 }}>
        {usage && <div className="mono small">{t('setUsageMonth', { n: usage.requests, x: `${usage.inputTokens.toLocaleString()} in / ${usage.outputTokens.toLocaleString()} out${s.priceInPerMTok || s.priceOutPerMTok ? ' · ≈ ' + money(usage.usd) : ''}` })}</div>}
        <div className="row wrap">
          <label className="field grow">{t('setPriceIn')}<input className="input mono" type="number" min={0} step={0.01} value={s.priceInPerMTok} onChange={(e) => void updateSettings({ priceInPerMTok: Number(e.target.value) || 0 })} /></label>
          <label className="field grow">{t('setPriceOut')}<input className="input mono" type="number" min={0} step={0.01} value={s.priceOutPerMTok} onChange={(e) => void updateSettings({ priceOutPerMTok: Number(e.target.value) || 0 })} /></label>
          <label className="field grow">{t('setLimit')}<input className="input mono" type="number" min={0} step={1} value={s.monthlyLimitUsd} onChange={(e) => void updateSettings({ monthlyLimitUsd: Number(e.target.value) || 0 })} /></label>
        </div>
        <div className="tiny faint">{t('setPriceNote')}</div>
      </div></div>

      <div className="section-title">{t('setMemory')}</div>
      <div className="panel"><div className="panel-b col">
        <Check checked={s.memoryEnabled} onChange={(v) => void updateSettings({ memoryEnabled: v })}>{t('setMemoryEnabled')}</Check>
        <Check checked={s.crossModuleMemory} onChange={(v) => void updateSettings({ crossModuleMemory: v })}>{t('setCross')}</Check>
        <Check checked={s.bilingualQueryExpansion} onChange={(v) => void updateSettings({ bilingualQueryExpansion: v })}>{t('setExpansion')}</Check>
        <Check checked={s.aiRerank} onChange={(v) => void updateSettings({ aiRerank: v })}>{t('setRerank')}</Check>
      </div></div>

      <div className="section-title">{t('setSecurity')}</div>
      <div className="panel"><div className="panel-b col" style={{ gap: 12 }}>
        <div className="row wrap">
          <b className="small">{t('setPin')}</b>
          {s.pinHash ? (
            <><span className="tag ok">✓</span><button className="btn sm" onClick={() => void clearPin()}>{t('setPinRemove')}</button><button className="btn sm" onClick={onLock}>{t('setLockNow')}</button></>
          ) : (
            <><input className="input mono" style={{ width: 160 }} inputMode="numeric" type="password" autoComplete="new-password" placeholder={t('setPinNew')} value={pin} onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))} />
              <button className="btn sm" disabled={!validPin(pin)} onClick={async () => { await setPin(pin); setPinInput(''); toast(t('save') + ' ✓'); }}>{t('setPinSet')}</button></>
          )}
        </div>
        <label className="field">{t('setAutoLock')}<input className="input mono" style={{ width: 120 }} type="number" min={0} max={240} value={s.autoLockMinutes} onChange={(e) => void updateSettings({ autoLockMinutes: Math.max(0, Number(e.target.value) || 0) })} disabled={!s.pinHash} /></label>
      </div></div>

      <div className="section-title">{t('setData')}</div>
      <div className="panel"><div className="panel-b col">
        <div className="row wrap">
          <button className="btn" onClick={async () => download(`persona-lab-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await exportAll(), (_k, v) => (v instanceof Uint8Array ? undefined : v), 2))}><Download />{t('setExportAll')}</button>
          <button className="btn danger" onClick={async () => { if (confirm(t('areYouSure')) && confirm(t('setDeleteAll') + '?')) { await wipeAll(); location.reload(); } }}><Trash2 />{t('setDeleteAll')}</button>
        </div>
      </div></div>

      <div className="section-title">{t('setRetention')}</div>
      <div className="panel"><div className="panel-b small muted">{t('setRetentionBody')}</div></div>

      <div className="section-title">{t('setAbout')}</div>
      <div className="panel"><div className="panel-b small"><span className="mono">{t('setVersion', { x: __APP_VERSION__ })}</span> · {native().kind}</div></div>
    </div>
  );
}

function KeyRow({ name, label, test, onChange }: { name: SecretName; label: string; test?: boolean; onChange?: () => void }) {
  const t = useT();
  const [st, setSt] = useState<{ present: boolean; tail?: string }>({ present: false });
  const [val, setVal] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = async () => setSt(await native().secretStatus(name));
  useEffect(() => { void refresh(); }, []);
  return (
    <div className="col">
      <b className="small row"><KeyRound size={14} />{label}</b>
      <div className="row wrap">
        <span className={`tag ${st.present ? 'ok' : ''}`}>{st.present ? t('setKeySaved', { x: st.tail ?? '' }) : t('setKeyNone')}</span>
        <input className="input mono grow" style={{ minWidth: 200 }} type="password" autoComplete="off" spellCheck={false} placeholder={t('setKeyPlaceholder')} value={val} onChange={(e) => setVal(e.target.value)} />
        <button className="btn sm primary" disabled={!val.trim()} onClick={async () => { await native().setSecret(name, val.trim()); setVal(''); await refresh(); onChange?.(); toast(t('save') + ' ✓'); }}>{t('save')}</button>
        {test && st.present && <button className="btn sm" disabled={busy} onClick={async () => { setBusy(true); const r = await testKey(); setMsg(r.ok ? { ok: true, text: t('setTestOk', { x: r.model }) } : { ok: false, text: r.error }); setBusy(false); }}><PlugZap />{t('setTest')}</button>}
        {st.present && <button className="btn sm ghost danger" onClick={async () => { if (confirm(t('areYouSure'))) { await native().deleteSecret(name); await refresh(); } }}>{t('setRemoveKey')}</button>}
      </div>
      {msg && <div className={`notice small ${msg.ok ? '' : 'danger'}`}>{msg.text}</div>}
    </div>
  );
}
