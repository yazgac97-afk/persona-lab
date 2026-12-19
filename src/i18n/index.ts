import { S, type Key } from './strings';
import { settings, useSettings, type Lang } from '../core/settings';

export function tr(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let s: string = S[key][lang === 'tr' ? 0 : 1];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Hook: returns a translator bound to the current interface language. */
export function useT() {
  const s = useSettings();
  return (key: Key, vars?: Record<string, string | number>) => tr(s.lang, key, vars);
}

export function t(key: Key, vars?: Record<string, string | number>) {
  return tr(settings().lang, key, vars);
}

/** Locale-aware date formatting (Turkish uses day.month order and Turkish month names). */
export function fmtDate(ts: number | undefined, lang: Lang, withTime = false): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
}

export type { Key };
