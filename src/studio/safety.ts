/**
 * Safety layer for the Psychology Studio.
 *
 * Two lines of defence:
 *  1. A local, deterministic check on what the user writes (TR + EN phrases). When it fires, the app shows a
 *     support panel immediately — before and independently of any AI answer.
 *  2. Instructions in every system prompt (see prompts.ts) for how the AI responds to distress.
 *
 * Resources: Turkey's single emergency number is 112 (verified on 19 Dec 2026 against reporting on the
 * Interior Ministry's 112 Emergency Call Centres, which merged police, gendarmerie, fire, ambulance, AFAD and
 * coast guard numbers into 112). Other countries: the user's local emergency number.
 *
 * This is not an emergency-monitoring service and the UI says so.
 */
import { fold } from '../library/text';

export type RiskLevel = 'none' | 'concern' | 'urgent';

// Folded (diacritics removed, lower case) phrase fragments.
const URGENT = [
  // English
  'kill myself', 'end my life', 'suicide', 'suicidal', 'want to die', 'better off dead', 'take my own life', 'overdose on purpose',
  'hurt myself', 'harm myself', 'cut myself', 'not want to live', 'no reason to live', 'going to jump',
  // Turkish
  'kendimi oldur', 'intihar', 'olmek istiyorum', 'yasamak istemiyorum', 'hayatima son', 'kendime zarar', 'kendimi kes',
  'olsem daha iyi', 'yasamanin anlami yok', 'kendimi asmak', 'atlayacagim', 'ilaclari bir kerede',
  'birini oldurecegim', 'onu oldurecegim', 'kill him', 'kill her', 'kill them',
];
const CONCERN = [
  'hopeless', 'cant go on', "can't go on", 'no way out', 'worthless', 'nobody would care', 'panic attack', 'cant breathe',
  'umutsuz', 'dayanamiyorum', 'cikis yok', 'degersizim', 'kimse umursamaz', 'panik atak', 'nefes alamiyorum', 'cok kotuyum',
];

export function assessRisk(text: string): RiskLevel {
  const t = ' ' + fold(text).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  if (URGENT.some((p) => t.includes(p))) return 'urgent';
  if (CONCERN.some((p) => t.includes(p))) return 'concern';
  return 'none';
}

export const SAFETY_PROMPT = `Safety (always applies):
- You are not a clinician and not an emergency service. Never diagnose, never prescribe or adjust medication, never claim to replace professional care.
- If the user mentions thoughts of suicide or self-harm, intent to harm someone, or a medical emergency: respond with warmth and without alarm, take it seriously, ask directly and gently about immediate safety, and encourage contacting emergency services (in Turkey: 112) or a trusted person right now. Keep the conversation going; do not end it or change topic. Do not give methods, means, or details that could be used for harm.
- Do not reinforce beliefs that seem detached from reality; gently share concern and suggest speaking with a professional or someone they trust.
- Do not encourage emotional dependency on you. Support the user's relationships and real-world help.
- Do not give individualised financial, legal or medical advice.`;
