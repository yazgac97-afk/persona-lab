import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { AiError } from '../core/ai';
import { t } from '../i18n';

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-h"><span className="grow">{title}</span><button className="btn icon sm ghost" onClick={onClose} aria-label={t('close')}><X /></button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

let toastSetter: ((s: string | null) => void) | null = null;
export function toast(s: string) { toastSetter?.(s); }
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { toastSetter = setMsg; return () => { toastSetter = null; }; }, []);
  useEffect(() => { if (!msg) return; const h = setTimeout(() => setMsg(null), 2800); return () => clearTimeout(h); }, [msg]);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

export function aiErrorText(e: unknown): string {
  if (e instanceof AiError) {
    if (e.code === 'no_key') return t('errAuth');
    if (e.code === 'limit') return t('errLimit');
    if (e.code === 'network') return t('errNetwork');
    if (e.code === 'aborted') return '';
  }
  return t('errGeneric', { x: (e as Error)?.message ?? String(e) });
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const txt = aiErrorText(error);
  if (!txt) return null;
  return (
    <div className="notice danger row">
      <span className="grow">{txt}</span>
      {error instanceof AiError && error.code === 'no_key' && <a className="btn sm" href="#/settings">{t('goSettings')}</a>}
      {onRetry && <button className="btn sm" onClick={onRetry}>{t('retry')}</button>}
    </div>
  );
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button key={String(o.v)} role="radio" aria-checked={o.v === value} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{children}</label>;
}

/** Small line chart (values 1..10 over time). */
export function Spark({ points, min = 1, max = 10, lang }: { points: { t: number; v: number }[]; min?: number; max?: number; lang: 'tr' | 'en' }) {
  const W = 600, H = 140, P = 26;
  if (points.length === 0) return <div className="empty">{t('none')}</div>;
  const t0 = points[0].t, t1 = points[points.length - 1].t || t0 + 1;
  const x = (tt: number) => P + ((tt - t0) / Math.max(1, t1 - t0)) * (W - P * 2);
  const y = (v: number) => H - P - ((v - min) / (max - min)) * (H - P * 2);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const fmt = (tt: number) => new Date(tt).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB', { day: '2-digit', month: 'short' });
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img">
      {[min, (min + max) / 2, max].map((v) => (
        <g key={v}><line className="grid-line" x1={P} x2={W - P} y1={y(v)} y2={y(v)} /><text x={4} y={y(v) + 3}>{v}</text></g>
      ))}
      <path className="line" d={d} />
      {points.map((p, i) => <circle key={i} className="dot" cx={x(p.t)} cy={y(p.v)} r={points.length > 40 ? 1.5 : 3} />)}
      <text x={P} y={H - 6}>{fmt(t0)}</text>
      <text x={W - P} y={H - 6} textAnchor="end">{fmt(t1)}</text>
    </svg>
  );
}

/** Auto-growing textarea that submits on Enter (Shift+Enter = newline). */
export function Composer({ value, onChange, onSubmit, placeholder, disabled }: { value: string; onChange: (v: string) => void; onSubmit: () => void; placeholder: string; disabled?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(220, el.scrollHeight) + 'px';
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="textarea"
      rows={1}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSubmit();
        }
      }}
    />
  );
}

export function download(name: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
