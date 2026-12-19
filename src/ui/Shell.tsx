import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, MessagesSquare, Library, NotebookPen, Brain, Layers, History, Settings as Cog, Drama, Dna, AudioLines,
  Theater, Reply, Mic, Dumbbell, FlaskConical, PanelLeftClose, PanelLeftOpen, Command, Search, Lock, Ellipsis,
} from 'lucide-react';
import { useT } from '../i18n';
import { PAGES, go, type PageId, type Route } from './routes';
import { updateSettings, useSettings } from '../core/settings';
import { Modal } from './kit';

export const ICONS: Record<PageId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard, studio: MessagesSquare, library: Library, reader: Library, journal: NotebookPen, memory: Brain,
  flashcards: Layers, history: History, settings: Cog, character: Drama, dna: Dna, voice: AudioLines, roleplay: Theater,
  response: Reply, coach: Mic, training: Dumbbell, research: FlaskConical,
};

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="1.5" y="1.5" width="21" height="21" rx="5" stroke="var(--accent)" strokeWidth="1.5" />
      <path d="M8 17V7h4.2a3.2 3.2 0 010 6.4H8" stroke="var(--text)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16.5" cy="16.5" r="1.6" fill="var(--accent)" />
    </svg>
  );
}

export function Shell({ route, title, actions, children, onLock }: { route: Route; title: ReactNode; actions?: ReactNode; children: ReactNode; onLock: () => void }) {
  const t = useT();
  const s = useSettings();
  const [palette, setPalette] = useState(false);
  const [more, setMore] = useState(false);
  const active = route.page === 'reader' ? 'library' : route.page;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); setPalette((p) => !p); return; }
      if (mod && e.key === 'b') { e.preventDefault(); void updateSettings({ navCollapsed: !s.navCollapsed }); return; }
      if (mod && e.altKey) {
        const p = PAGES.find((x) => x.shortcut === e.key);
        if (p) { e.preventDefault(); go(p.id); }
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [s.navCollapsed]);

  const core = PAGES.filter((p) => !p.planned && p.id !== 'settings');
  const planned = PAGES.filter((p) => p.planned);
  const bottom: PageId[] = ['dashboard', 'studio', 'library', 'journal'];

  const item = (id: PageId, label: string, plannedPhase?: number) => {
    const Icon = ICONS[id];
    return (
      <button key={id} className={`nav-item${active === id ? ' active' : ''}${plannedPhase ? ' planned' : ''}`} onClick={() => go(id)} title={label}>
        <Icon /><span className="nav-label grow">{label}</span>
        {plannedPhase ? <span className="nav-label tag tiny">F{plannedPhase}</span> : null}
      </button>
    );
  };

  return (
    <div className={`app${s.navCollapsed ? ' collapsed' : ''}`}>
      <nav className="nav" aria-label="main">
        <div className="nav-head"><BrandMark /><span className="brand">PERSONA LAB</span></div>
        <div className="nav-scroll">
          <div className="nav-group">{t('groupCore')}</div>
          {core.map((p) => item(p.id, t(p.label)))}
          <div className="nav-group">{t('groupPlanned')}</div>
          {planned.map((p) => item(p.id, t(p.label), p.planned))}
        </div>
        <div className="nav-foot">
          {item('settings', t('navSettings'))}
          <button className="nav-item" onClick={() => void updateSettings({ navCollapsed: !s.navCollapsed })} title="Ctrl+B">
            {s.navCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}<span className="nav-label">{s.navCollapsed ? '' : 'Ctrl+B'}</span>
          </button>
        </div>
      </nav>
      <div className="main">
        <header className="topbar">
          <span className="show-mobile"><BrandMark /></span>
          <h1 className="grow">{title}</h1>
          {actions}
          <button className="btn ghost sm hide-mobile" onClick={() => setPalette(true)} title={t('commandPalette')}><Search /><span className="kbd">Ctrl K</span></button>
          <button className="btn ghost icon sm show-mobile" onClick={() => setPalette(true)} aria-label={t('commandPalette')}><Command /></button>
          {s.pinHash && <button className="btn ghost icon sm" onClick={onLock} aria-label={t('setLockNow')} title={t('setLockNow')}><Lock /></button>}
        </header>
        <div className="content">{children}</div>
        <div className="bottom-nav">
          {bottom.map((id) => {
            const Icon = ICONS[id];
            const p = PAGES.find((x) => x.id === id)!;
            return <button key={id} className={active === id ? 'active' : ''} onClick={() => go(id)}><Icon />{t(p.label)}</button>;
          })}
          <button className={!bottom.includes(active as PageId) ? 'active' : ''} onClick={() => setMore(true)}><Ellipsis />{t('navMore')}</button>
        </div>
      </div>
      {palette && <Palette onClose={() => setPalette(false)} />}
      {more && (
        <Modal title={t('navMore')} onClose={() => setMore(false)}>
          <div className="col">{PAGES.filter((p) => !bottom.includes(p.id)).map((p) => {
            const Icon = ICONS[p.id];
            return <button key={p.id} className="nav-item" onClick={() => { setMore(false); go(p.id); }}><Icon /><span className="grow">{t(p.label)}</span>{p.planned ? <span className="tag tiny">F{p.planned}</span> : null}</button>;
          })}</div>
        </Modal>
      )}
    </div>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useSettings();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const cmds = useMemo(() => {
    const list: { label: string; icon: typeof Search; run: () => void; hint?: string }[] = PAGES.map((p) => ({ label: t(p.label), icon: ICONS[p.id], run: () => go(p.id), hint: p.shortcut ? `Ctrl Alt ${p.shortcut}` : p.planned ? `F${p.planned}` : undefined }));
    list.push({ label: `${t('setLanguage')}: ${s.lang === 'tr' ? 'English' : 'Türkçe'}`, icon: Cog, run: () => void updateSettings({ lang: s.lang === 'tr' ? 'en' : 'tr' }) });
    for (const th of ['graphite', 'midnight', 'light', 'warm'] as const) list.push({ label: `${t('setTheme')}: ${t(`theme_${th}`)}`, icon: Cog, run: () => void updateSettings({ theme: th }) });
    list.push({ label: t('studioNew'), icon: MessagesSquare, run: () => go('studio', 'new') });
    list.push({ label: t('libImport'), icon: Library, run: () => go('library', 'import') });
    list.push({ label: t('jNew'), icon: NotebookPen, run: () => go('journal', 'new') });
    return list;
  }, [t, s.lang]);
  const fq = q.toLocaleLowerCase(s.lang === 'tr' ? 'tr-TR' : 'en-US');
  const shown = cmds.filter((c) => c.label.toLocaleLowerCase(s.lang === 'tr' ? 'tr-TR' : 'en-US').includes(fq));
  const run = (i: number) => { const c = shown[i]; if (c) { onClose(); c.run(); } };
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal palette">
        <input
          autoFocus className="input" placeholder={t('cmdPlaceholder')} value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((x) => Math.min(shown.length - 1, x + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((x) => Math.max(0, x - 1)); }
            else if (e.key === 'Enter') run(sel);
          }}
        />
        <div style={{ overflowY: 'auto', maxHeight: '50vh', padding: '6px 0' }}>
          {shown.map((c, i) => {
            const Icon = c.icon;
            return <div key={c.label} className={`item${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => run(i)}><Icon /><span className="grow">{c.label}</span>{c.hint && <span className="kbd">{c.hint}</span>}</div>;
          })}
        </div>
      </div>
    </div>
  );
}
