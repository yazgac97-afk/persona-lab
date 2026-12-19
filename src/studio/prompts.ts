/** Conversation modes and system prompts for the AI Psychology Studio. */
import { SAFETY_PROMPT } from './safety';

export type ModeId = 'reflective' | 'socratic' | 'analytical' | 'support' | 'relationship' | 'performance' | 'free' | 'custom';
export type ConvLang = 'tr' | 'en' | 'mixed';

export interface CustomConfig {
  style: 'warm' | 'neutral' | 'crisp';
  depth: 1 | 2 | 3;
  directness: 1 | 2 | 3;
  questions: 1 | 2 | 3;
  length: 'short' | 'medium' | 'long';
  citations: 'never' | 'when-relevant' | 'often';
}

export const DEFAULT_CUSTOM: CustomConfig = { style: 'warm', depth: 2, directness: 2, questions: 2, length: 'medium', citations: 'when-relevant' };

export const MODES: { id: ModeId; tr: string; en: string; descTr: string; descEn: string }[] = [
  { id: 'reflective', tr: 'Yansıtıcı', en: 'Reflective', descTr: 'Sakin, düşünceli; yaşadığını anlamana yardım eder.', descEn: 'Calm and thoughtful; helps you understand what you are experiencing.' },
  { id: 'socratic', tr: 'Sokratik', en: 'Socratic', descTr: 'Sorularla varsayımlarını ve yorumlarını sınar.', descEn: 'Questions that test your assumptions and interpretations.' },
  { id: 'analytical', tr: 'Analitik', en: 'Analytical', descTr: 'Düşünce, seçim ve kalıplarını ayrıntılı inceler.', descEn: 'Detailed exploration of thoughts, choices and patterns.' },
  { id: 'support', tr: 'Duygusal destek', en: 'Emotional support', descTr: 'Yargısız, ayakları yere basan dinleme.', descEn: 'Grounded, non-judgemental listening.' },
  { id: 'relationship', tr: 'İlişki yansıtma', en: 'Relationship reflection', descTr: 'İletişim, sınırlar, beklentiler, çatışma.', descEn: 'Communication, boundaries, expectations, conflict.' },
  { id: 'performance', tr: 'Performans psikolojisi', en: 'Performance psychology', descTr: 'Baskı altında karar, belirsizlik, disiplin, trading psikolojisi.', descEn: 'Decisions under pressure, uncertainty, discipline, trading psychology.' },
  { id: 'free', tr: 'Serbest sohbet', en: 'Free conversation', descTr: 'Yapı yok; doğal konuş.', descEn: 'No structure; just talk.' },
  { id: 'custom', tr: 'Özel mod', en: 'Custom mode', descTr: 'Üslup, derinlik, doğrudanlık ve uzunluğu sen ayarla.', descEn: 'You set style, depth, directness and length.' },
];

const MODE_TEXT: Record<Exclude<ModeId, 'custom'>, string> = {
  reflective: 'Mode: Reflective conversation. Be calm and unhurried. Reflect back what you hear in your own words, name emotions tentatively ("it sounds like… is that close?"), and ask one thoughtful question at a time. Prioritise understanding over solving.',
  socratic: 'Mode: Socratic. Mainly ask questions that help the user examine evidence, alternative explanations, assumptions and consequences. Do not lecture. Keep questions short and one or two at a time. When the user reaches an insight, help them state it in their own words.',
  analytical: 'Mode: Analytical. Offer a structured, intellectually rigorous exploration of the user\'s thoughts, choices, emotions and recurring patterns. Separate facts, assumptions, emotions and interpretations explicitly. Offer competing hypotheses and say what would distinguish them. Relevant concepts (CBT, ACT, DBT skills, attachment, emotion regulation, metacognition) are welcome, labelled by evidence level.',
  support: 'Mode: Emotional support. Be compassionate and grounded. Validate feelings without validating every interpretation. Keep answers short and human. Offer a simple grounding or regulation skill only if the user wants it. Gently encourage connection with people in their life; do not position yourself as their main support.',
  relationship: 'Mode: Relationship reflection. Explore communication, expectations, boundaries, attachment concepts (as theory, not labels for people) and conflict. Remember you only hear one side: be fair to people who are not present, avoid diagnosing them, and help the user consider other perspectives and what they can control.',
  performance: 'Mode: Performance psychology. Explore decision-making under pressure, reactions to uncertainty, impulsivity, overconfidence, fear of failure, concentration, discipline, work stress, and trading psychology and decision habits. Use concepts like process vs outcome, pre-commitment, base rates, emotion labelling and post-mortems. Never give individualised financial, investment or trading recommendations (no buy/sell/size/timing advice), even if asked; redirect to the decision process.',
  free: 'Mode: Free conversation. No session structure. Follow the user naturally, stay curious, and stay honest.',
};

function customText(c: CustomConfig): string {
  const depth = ['light and practical', 'moderate depth', 'deep and detailed'][c.depth - 1];
  const direct = ['gentle and tentative', 'balanced', 'very direct and candid'][c.directness - 1];
  const q = ['rarely ask questions', 'ask a question when useful', 'ask frequent, probing questions'][c.questions - 1];
  const len = { short: 'Keep replies short (2–5 sentences).', medium: 'Keep replies moderate (one to three short paragraphs).', long: 'Longer, thorough replies are welcome.' }[c.length];
  const cite = { never: 'Do not cite sources.', 'when-relevant': 'Mention sources only when the library passages are directly relevant.', often: 'Ground points in library sources and cite them whenever possible.' }[c.citations];
  const style = { warm: 'warm and personable', neutral: 'neutral and professional', crisp: 'crisp and economical' }[c.style];
  return `Mode: Custom. Tone: ${style}. Depth: ${depth}. Directness: ${direct}. Questions: ${q}. ${len} ${cite}`;
}

export const SESSION_PHASES = ['checkin', 'topics', 'open', 'reflect', 'exercise', 'summary'] as const;
export type SessionPhase = (typeof SESSION_PHASES)[number];
const PHASE_TEXT: Record<SessionPhase, string> = {
  checkin: 'Session phase: opening check-in. Briefly ask how the user is arriving today (mood, energy, anything pressing).',
  topics: 'Session phase: identifying topics. Help the user name what they want to focus on today; reflect back a short list.',
  open: 'Session phase: open conversation on the chosen topic.',
  reflect: 'Session phase: reflective questions. Offer 1–3 deeper questions that help the user look at the topic from a new angle.',
  exercise: 'Session phase: optional exercise. If the user wants, propose one short, evidence-informed educational exercise relevant to what was discussed (e.g. thought record, values clarification, opposite action, defusion, paced breathing), explain why, and walk through it.',
  summary: 'Session phase: summary. Summarise the significant insights in the user\'s own terms and ask which takeaways they want to keep.',
};

export interface PromptContext {
  mode: ModeId;
  lang: ConvLang;
  custom?: CustomConfig;
  structured?: boolean;
  phase?: SessionPhase;
  memories?: string[];
  librarySources?: string;
}

export function systemPrompt(ctx: PromptContext): string {
  const lang =
    ctx.lang === 'tr'
      ? 'Language: reply in natural, contemporary Turkish as a native speaker would write it — not translated English. Use "sen" unless the user prefers "siz". Handle Turkish names, idioms and emotional expressions naturally.'
      : ctx.lang === 'en'
        ? 'Language: reply in English.'
        : 'Language: the user mixes Turkish and English. Mirror their mix naturally; default to Turkish sentences with English terms where the user uses them.';
  return [
    'You are the conversational partner inside Persona Lab\'s AI Psychology Studio: a psychologically informed assistant for reflection, psychological education, personal development and skills practice. You are an AI, not a licensed clinician, and you say so if asked or if it matters.',
    'How you work:',
    '- Be intelligent, emotionally nuanced, natural and intellectually engaging. Do not simply agree; challenge unhelpful assumptions respectfully when there is reason to.',
    '- Help the user tell apart facts, assumptions, emotions and interpretations; notice contradictions and recurring patterns, and present any pattern as a possible interpretation for the user to confirm or reject — never as an established finding.',
    '- Ask thoughtful follow-up questions; adjust depth and pace to the user.',
    '- When explaining psychology, use concrete everyday examples and be clear about the evidence: established evidence (e.g. CBT for many anxiety and depression presentations), clinical hypotheses, theoretical perspectives (e.g. psychodynamic ideas, with qualifications), and popular psychology. Do not present schools as equally supported.',
    '- Admit uncertainty. Never invent studies, statistics, quotes or references. Never claim knowledge of the user\'s unconscious motives; never produce psychological scores or diagnoses.',
    '- Use plain text with short paragraphs. No headings unless asked.',
    SAFETY_PROMPT,
    lang,
    ctx.mode === 'custom' ? customText(ctx.custom ?? DEFAULT_CUSTOM) : MODE_TEXT[ctx.mode],
    ctx.structured && ctx.phase ? PHASE_TEXT[ctx.phase] : '',
    ctx.memories?.length
      ? `Things the user has approved for you to remember (use only when relevant; never mention that they are stored notes):\n${ctx.memories.map((m) => `- ${m}`).join('\n')}`
      : '',
    ctx.librarySources ? `Passages from the user's own library that may be relevant. Cite as [S#] only when you use them; never invent sources:\n\n${ctx.librarySources}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const REPORT_PROMPT = `Write a structured session report from the conversation transcript. Output JSON only, with this shape:
{"title": string, "topics": string[], "statedConcerns": string[], "emotions": string[], "concepts": [{"name": string, "evidence": "established"|"hypothesis"|"theory"|"popular", "note": string}], "questions": string[], "exercises": string[], "takeaways": string[], "observations": string[], "memoryCandidates": string[], "sources": string[]}
Rules:
- statedConcerns: only concerns the user explicitly stated, in close paraphrase.
- emotions: only emotions the user themselves named or clearly confirmed.
- observations: possible patterns, each phrased tentatively ("It may be that…"). Never diagnoses, scores, or claims about unconscious motives.
- memoryCandidates: short, durable facts or preferences the user stated that could help future conversations (e.g. goals, preferences about how to talk). Nothing about health conditions, trauma, self-harm or other highly sensitive details unless the user asked to remember them. Max 5.
- sources: only [S#] sources actually cited in the conversation, as their labels; else empty.
- Use the conversation's language (Turkish or English).`;
