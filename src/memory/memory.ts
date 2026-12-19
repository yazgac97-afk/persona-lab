/**
 * Personal Intelligence Memory — user-controlled, encrypted, per-module.
 *
 * Every memory carries: source, created/updated dates, confirmation status, category, privacy level, scope
 * (which module it belongs to) and an enabled flag. Only confirmed + enabled memories are ever sent to the AI,
 * and only memories of the current module unless the user turned on cross-module sharing (and the memory's
 * privacy level allows it).
 */
import { all, del, put, uid, type Rec } from '../core/db';
import { settings } from '../core/settings';
import { tokenize } from '../library/text';

export type MemoryCategory = 'preference' | 'goal' | 'concern' | 'insight' | 'character' | 'trait' | 'learning' | 'context';
export type MemoryScope = 'studio' | 'character' | 'global';
export type Privacy = 'normal' | 'sensitive' | 'private';
export type Confirmation = 'proposed' | 'confirmed' | 'rejected';

export interface MemoryRec extends Rec {
  scope: MemoryScope;
  category: MemoryCategory;
  content: string;
  source: string;
  status: Confirmation;
  privacy: Privacy;
  enabled: boolean;
}

export const CATEGORIES: MemoryCategory[] = ['preference', 'goal', 'concern', 'insight', 'character', 'trait', 'learning', 'context'];

export async function listMemories(): Promise<MemoryRec[]> {
  return (await all<MemoryRec>('memories')).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export async function saveMemory(m: Partial<MemoryRec> & { content: string }): Promise<MemoryRec> {
  return put<MemoryRec>('memories', {
    id: m.id ?? uid(),
    scope: m.scope ?? 'studio',
    category: m.category ?? 'context',
    content: m.content.trim(),
    source: m.source ?? 'manual',
    status: m.status ?? 'confirmed',
    privacy: m.privacy ?? 'normal',
    enabled: m.enabled ?? true,
    createdAt: m.createdAt,
  });
}

export async function deleteMemory(id: string) {
  await del('memories', id);
}

/** Which memories may be used in a module right now. Pure function for testing. */
export function usableIn(mems: MemoryRec[], scope: Exclude<MemoryScope, 'global'>, cross: boolean, enabled = true): MemoryRec[] {
  if (!enabled) return [];
  return mems.filter((m) => {
    if (m.status !== 'confirmed' || !m.enabled || m.privacy === 'private') return false;
    if (m.scope === scope || m.scope === 'global') return true;
    // crossing modules: only when the user turned it on, and never for sensitive memories
    return cross && m.privacy === 'normal';
  });
}

/** Pick the most relevant usable memories for a message (keyword overlap + recency), max n. */
export async function relevantMemories(text: string, scope: Exclude<MemoryScope, 'global'>, n = 8): Promise<string[]> {
  const s = settings();
  const usable = usableIn(await listMemories(), scope, s.crossModuleMemory, s.memoryEnabled);
  if (!usable.length) return [];
  const q = new Set(tokenize(text));
  const scored = usable.map((m) => {
    const toks = tokenize(m.content);
    const overlap = toks.filter((t) => q.has(t)).length;
    const base = m.category === 'preference' || m.category === 'goal' ? 0.5 : 0; // preferences/goals are broadly useful
    return { m, score: overlap + base + (m.updatedAt ?? 0) / 1e15 };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, n).map((x) => x.m.content);
}

export function exportMemories(mems: MemoryRec[]): string {
  return JSON.stringify(mems.map(({ id, scope, category, content, source, status, privacy, enabled, createdAt, updatedAt }) => ({ id, scope, category, content, source, status, privacy, enabled, createdAt: new Date(createdAt ?? 0).toISOString(), updatedAt: new Date(updatedAt ?? 0).toISOString() })), null, 2);
}
