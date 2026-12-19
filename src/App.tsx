import { useEffect, useState } from 'react';
import { useT } from './i18n';
import { updateSettings, useSettings } from './core/settings';
import { checkPin, startAutoLock } from './core/lock';
import { Shell, BrandMark } from './ui/Shell';
import { PAGES, useRoute } from './ui/routes';
import { Modal, ToastHost } from './ui/kit';
import { Planned } from './ui/Planned';
import { Dashboard } from './dashboard/Dashboard';
import { Journal } from './dashboard/Journal';
import { Studio } from './studio/Studio';
import { HistoryPage } from './studio/HistoryPage';
import { LibraryPage } from './library/LibraryPage';
import { Reader } from './library/Reader';
import { MemoryManager } from './memory/MemoryManager';
import { Flashcards } from './training/Flashcards';
import { SettingsPage } from './settings/SettingsPage';

export function App() {
  const t = useT();
  const s = useSettings();
  const route = useRoute();
  const [locked, setLocked] = useState(() => !!s.pinHash);

  useEffect(() => {
    document.documentElement.dataset.theme = s.theme;
    document.documentElement.lang = s.lang;
    document.documentElement.style.setProperty('--scale', String(s.textScale));
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#0E1013');
  }, [s.theme, s.lang, s.textScale]);

  useEffect(() => startAutoLock(() => setLocked(true)), []);

  const def = PAGES.find((p) => p.id === route.page);
  const title = route.page === 'reader' ? t('navLibrary') : def ? t(def.label) : '';
  const lock = () => { if (s.pinHash) setLocked(true); };

  let body;
  switch (route.page) {
    case 'dashboard': body = <Dashboard />; break;
    case 'studio': body = <Studio arg={route.arg} />; break;
    case 'library': body = <LibraryPage arg={route.arg} />; break;
    case 'reader': body = <Reader arg={route.arg} />; break;
    case 'journal': body = <Journal />; break;
    case 'memory': body = <MemoryManager />; break;
    case 'flashcards': body = <Flashcards />; break;
    case 'history': body = <HistoryPage />; break;
    case 'settings': body = <SettingsPage onLock={lock} />; break;
    default: body = <Planned page={route.page} />;
  }
  const full = route.page === 'studio' || route.page === 'reader';

  return (
    <>
      <Shell route={route} title={title} onLock={lock}>
        {full ? <div className="page full">{body}</div> : body}
      </Shell>
      <ToastHost />
      {!s.onboarded && !locked && (
        <Modal title={t('obTitle')} onClose={() => void updateSettings({ onboarded: true })} footer={<button className="btn primary" onClick={() => void updateSettings({ onboarded: true })}>{t('obStart')}</button>}>
          <p style={{ marginTop: 0 }}>{t('obBody')}</p>
          <p className="small muted">{t('studioDisclaimer')}</p>
          <div className="row"><span className="small">{t('setLanguage')}:</span>
            <button className={`btn sm${s.lang === 'tr' ? ' primary' : ''}`} onClick={() => void updateSettings({ lang: 'tr' })}>Türkçe</button>
            <button className={`btn sm${s.lang === 'en' ? ' primary' : ''}`} onClick={() => void updateSettings({ lang: 'en' })}>English</button>
          </div>
        </Modal>
      )}
      {locked && s.pinHash && <LockScreen onUnlock={() => setLocked(false)} />}
    </>
  );
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const t = useT();
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = async () => {
    if (await checkPin(pin)) onUnlock();
    else { setWrong(true); setPin(''); }
  };
  return (
    <div className="lock">
      <div className="col" style={{ alignItems: 'center', gap: 14, width: 260 }}>
        <BrandMark />
        <b>{t('lockTitle')}</b>
        <input className="input mono" autoFocus type="password" inputMode="numeric" placeholder={t('lockPin')} value={pin} style={{ textAlign: 'center', letterSpacing: '0.3em' }}
          onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 8)); setWrong(false); }}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
        {wrong && <span className="small" style={{ color: 'var(--danger)' }}>{t('lockWrong')}</span>}
        <button className="btn primary" style={{ width: '100%' }} onClick={() => void submit()}>{t('unlock')}</button>
      </div>
    </div>
  );
}
