/** Hash routing: #/page or #/page/arg. Works the same in Electron (file://), Android and the browser. */
import { useEffect, useState } from 'react';
import type { Key } from '../i18n';

export type PageId =
  | 'dashboard' | 'studio' | 'library' | 'reader' | 'journal' | 'memory' | 'flashcards' | 'history' | 'settings'
  | 'character' | 'dna' | 'roleplay' | 'response' | 'voice' | 'coach' | 'training' | 'research';

export interface Route { page: PageId; arg?: string }

export function parseHash(h: string): Route {
  const [, page, arg] = h.replace(/^#/, '').split('/');
  const p = (page || 'dashboard') as PageId;
  return { page: PAGES.some((x) => x.id === p) || p === 'reader' ? p : 'dashboard', arg: arg ? decodeURIComponent(arg) : undefined };
}

export function go(page: PageId, arg?: string) {
  location.hash = `#/${page}${arg ? '/' + encodeURIComponent(arg) : ''}`;
}

export function useRoute(): Route {
  const [r, set] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const h = () => set(parseHash(location.hash));
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  return r;
}

export interface PageDef { id: PageId; label: Key; planned?: number; shortcut?: string }

export const PAGES: PageDef[] = [
  { id: 'dashboard', label: 'navDashboard', shortcut: '1' },
  { id: 'studio', label: 'navStudio', shortcut: '2' },
  { id: 'library', label: 'navLibrary', shortcut: '3' },
  { id: 'journal', label: 'navJournal', shortcut: '4' },
  { id: 'flashcards', label: 'navFlashcards', shortcut: '5' },
  { id: 'memory', label: 'navMemory', shortcut: '6' },
  { id: 'history', label: 'navHistory', shortcut: '7' },
  { id: 'character', label: 'navCharacter', planned: 4 },
  { id: 'dna', label: 'navDna', planned: 4 },
  { id: 'voice', label: 'navVoice', planned: 3 },
  { id: 'roleplay', label: 'navRoleplay', planned: 5 },
  { id: 'response', label: 'navResponse', planned: 5 },
  { id: 'coach', label: 'navCoach', planned: 5 },
  { id: 'training', label: 'navTraining', planned: 6 },
  { id: 'research', label: 'navResearch', planned: 6 },
  { id: 'settings', label: 'navSettings', shortcut: ',' },
];
