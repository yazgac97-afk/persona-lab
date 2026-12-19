/** Conversation and session-report storage (encrypted stores). */
import { all, byIndex, del, delByIndex, get, put, uid, type Rec } from '../core/db';
import { askJson, type ChatTurn } from '../core/ai';
import type { ConvLang, CustomConfig, ModeId, SessionPhase } from './prompts';
import { REPORT_PROMPT } from './prompts';

export interface ConversationRec extends Rec {
  module: 'studio' | 'library';
  title: string;
  mode: ModeId;
  lang: ConvLang;
  custom?: CustomConfig;
  structured: boolean;
  phase: SessionPhase;
  useLibrary: boolean;
  useMemory: boolean;
  reportId?: string;
}

export interface MessageRec extends Rec {
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  /** library sources used for an assistant message: [S#] → label + chunk id */
  sources?: { n: number; label: string; chunkId: string; docId: string; pageIndex: number }[];
  risk?: 'none' | 'concern' | 'urgent';
}

export interface ReportConcept { name: string; evidence: 'established' | 'hypothesis' | 'theory' | 'popular'; note: string }
export interface ReportRec extends Rec {
  conversationId: string;
  title: string;
  topics: string[];
  statedConcerns: string[];
  emotions: string[];
  concepts: ReportConcept[];
  questions: string[];
  exercises: string[];
  takeaways: string[];
  observations: string[];
  memoryCandidates: string[];
  sources: string[];
}

export async function listConversations(): Promise<ConversationRec[]> {
  return (await all<ConversationRec>('conversations')).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export async function getConversation(id: string) {
  return get<ConversationRec>('conversations', id);
}

export async function saveConversation(c: Partial<ConversationRec> & { id?: string }): Promise<ConversationRec> {
  return put<ConversationRec>('conversations', {
    id: c.id ?? uid(),
    module: c.module ?? 'studio',
    title: c.title ?? '',
    mode: c.mode ?? 'reflective',
    lang: c.lang ?? 'tr',
    custom: c.custom,
    structured: c.structured ?? false,
    phase: c.phase ?? 'checkin',
    useLibrary: c.useLibrary ?? false,
    useMemory: c.useMemory ?? true,
    reportId: c.reportId,
    createdAt: c.createdAt,
  });
}

export async function messagesOf(conversationId: string): Promise<MessageRec[]> {
  return (await byIndex<MessageRec>('messages', 'conversationId', conversationId)).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

export async function addMessage(m: Omit<MessageRec, 'id'> & { id?: string }): Promise<MessageRec> {
  return put<MessageRec>('messages', { ...m, id: m.id ?? uid() } as MessageRec);
}

export async function deleteConversation(id: string) {
  const c = await getConversation(id);
  await delByIndex('messages', 'conversationId', id);
  if (c?.reportId) await del('reports', c.reportId);
  await del('conversations', id);
}

export async function listReports(): Promise<ReportRec[]> {
  return (await all<ReportRec>('reports')).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export async function saveReport(r: ReportRec) {
  return put<ReportRec>('reports', r);
}

export function transcript(msgs: { role: string; content: string }[]): string {
  return msgs.map((m) => `${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${m.content}`).join('\n\n');
}

export async function generateReport(conversationId: string, msgs: ChatTurn[]): Promise<ReportRec> {
  const text = transcript(msgs.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : '' })));
  const j = await askJson<Omit<ReportRec, 'id' | 'conversationId'>>({
    kind: 'docs',
    purpose: 'report',
    maxTokens: 2500,
    system: REPORT_PROMPT,
    messages: [{ role: 'user', content: text.slice(-60000) }],
  });
  const arr = (x: unknown) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string') : []) as string[];
  return {
    id: uid(),
    conversationId,
    title: String(j.title ?? ''),
    topics: arr(j.topics),
    statedConcerns: arr(j.statedConcerns),
    emotions: arr(j.emotions),
    concepts: Array.isArray(j.concepts) ? j.concepts.filter((c) => c && typeof c.name === 'string') : [],
    questions: arr(j.questions),
    exercises: arr(j.exercises),
    takeaways: arr(j.takeaways),
    observations: arr(j.observations),
    memoryCandidates: arr(j.memoryCandidates).slice(0, 5),
    sources: arr(j.sources),
  };
}
