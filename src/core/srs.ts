/** Spaced repetition (SM-2 variant). Pure functions + flashcard storage. */
import { all, del, put, uid, type Rec } from './db';

export interface CardRec extends Rec {
  front: string;
  back: string;
  source: string;
  due: number;
  interval: number; // days
  ease: number;
  reps: number;
  lapses: number;
}

export type Grade = 'again' | 'hard' | 'good' | 'easy';
const DAY = 86_400_000;

export function schedule(c: Pick<CardRec, 'interval' | 'ease' | 'reps' | 'lapses'>, g: Grade, now = Date.now()) {
  let { interval, ease, reps, lapses } = c;
  if (g === 'again') {
    lapses += 1;
    reps = 0;
    interval = 0; // again today (10 minutes)
    ease = Math.max(1.3, ease - 0.2);
    return { interval, ease, reps, lapses, due: now + 10 * 60_000 };
  }
  const q = g === 'hard' ? 3 : g === 'good' ? 4 : 5;
  ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  reps += 1;
  if (reps === 1) interval = g === 'easy' ? 3 : 1;
  else if (reps === 2) interval = g === 'hard' ? 3 : g === 'easy' ? 8 : 6;
  else interval = Math.round(interval * (g === 'hard' ? 1.2 : g === 'easy' ? ease * 1.3 : ease));
  interval = Math.max(1, interval);
  return { interval, ease, reps, lapses, due: now + interval * DAY };
}

export async function addCards(cards: { front: string; back: string; source: string }[]) {
  for (const c of cards) await put<CardRec>('flashcards', { id: uid(), ...c, due: Date.now(), interval: 0, ease: 2.5, reps: 0, lapses: 0 });
}

export async function listCards(): Promise<CardRec[]> {
  return (await all<CardRec>('flashcards')).sort((a, b) => a.due - b.due);
}

export async function gradeCard(c: CardRec, g: Grade) {
  await put<CardRec>('flashcards', { ...c, ...schedule(c, g) });
}

export async function deleteCard(id: string) {
  await del('flashcards', id);
}
