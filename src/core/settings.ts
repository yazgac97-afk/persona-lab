/** App settings: kept in the encrypted-at-rest kv store (settings themselves are not sensitive). */
import { useEffect, useState } from 'react';
import { kvGet, kvSet } from './db';

export type Lang = 'tr' | 'en';
export type Theme = 'graphite' | 'midnight' | 'light' | 'warm';

export interface Settings {
  lang: Lang;
  theme: Theme;
  /** Model used for conversation and analysis. Empty = first "sonnet" line model the API lists. */
  modelChat: string;
  /** Model used for library answers, reports and quizzes. Empty = same as chat. */
  modelDocs: string;
  /** Monthly spending limit in USD (0 = no limit). */
  monthlyLimitUsd: number;
  /** USD per million tokens, entered by the user from Anthropic's price list (prices change; not hard-coded). */
  priceInPerMTok: number;
  priceOutPerMTok: number;
  /** Long-term memory: may approved memories be used in conversations at all. */
  memoryEnabled: boolean;
  /** May memories from the Psychology Studio be used in the Character Lab (and vice versa). Off by default. */
  crossModuleMemory: boolean;
  /** Let the AI rewrite a library query into the other language (TR↔EN) before keyword search. */
  bilingualQueryExpansion: boolean;
  /** Ask the AI to re-rank the top library passages before answering (costs a small extra request). */
  aiRerank: boolean;
  /** Auto-lock after this many minutes in the background / idle (0 = off). */
  autoLockMinutes: number;
  /** PBKDF2 hash of the app PIN (empty = no PIN). */
  pinHash: string;
  pinSalt: string;
  textScale: number;
  navCollapsed: boolean;
  onboarded: boolean;
}

export const DEFAULTS: Settings = {
  lang: 'tr',
  theme: 'graphite',
  modelChat: '',
  modelDocs: '',
  monthlyLimitUsd: 0,
  priceInPerMTok: 0,
  priceOutPerMTok: 0,
  memoryEnabled: true,
  crossModuleMemory: false,
  bilingualQueryExpansion: true,
  aiRerank: false,
  autoLockMinutes: 0,
  pinHash: '',
  pinSalt: '',
  textScale: 1,
  navCollapsed: false,
  onboarded: false,
};

let current: Settings = { ...DEFAULTS };
const listeners = new Set<(s: Settings) => void>();

export async function loadSettings(): Promise<Settings> {
  const saved = await kvGet<Partial<Settings>>('settings');
  current = { ...DEFAULTS, ...(saved ?? {}) };
  return current;
}

export function settings(): Settings {
  return current;
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  current = { ...current, ...patch };
  listeners.forEach((f) => f(current));
  await kvSet('settings', current);
}

export function useSettings(): Settings {
  const [s, set] = useState(current);
  useEffect(() => {
    listeners.add(set);
    return () => { listeners.delete(set); };
  }, []);
  return s;
}
