/**
 * Initial import catalog. These are titles only: no book content ships with the app. A catalog entry becomes
 * "available" when the user imports their own authorised copy and it is matched to the entry.
 *
 * `kind` and `evidence` are Persona Lab's editorial labels, shown in the UI as such, to keep evidence-based
 * clinical manuals apart from theory, craft and popular books. They are not ratings of quality.
 */
import { fold } from './text';

export type CatalogGroup = 'psychology' | 'character';
export type SourceKind = 'clinical-manual' | 'client-workbook' | 'academic-handbook' | 'textbook' | 'academic-theory' | 'craft' | 'popular';
export type Evidence = 'evidence-based-treatment' | 'research-synthesis' | 'theoretical' | 'practitioner' | 'popular-interpretive';

export interface CatalogEntry {
  id: string;
  title: string;
  authors: string;
  group: CatalogGroup;
  kind: SourceKind;
  evidence: Evidence;
  use: { tr: string; en: string };
}

export const CATALOG: CatalogEntry[] = [
  { id: 'beck-cbt', title: 'Cognitive Behavior Therapy: Basics and Beyond', authors: 'Judith S. Beck', group: 'psychology', kind: 'clinical-manual', evidence: 'evidence-based-treatment', use: { tr: 'Düşünce ve davranış kalıpları', en: 'Thought and behaviour patterns' } },
  { id: 'hayes-act', title: 'Acceptance and Commitment Therapy', authors: 'Hayes, Strosahl, Wilson', group: 'psychology', kind: 'clinical-manual', evidence: 'evidence-based-treatment', use: { tr: 'Psikolojik esneklik', en: 'Psychological flexibility' } },
  { id: 'linehan-dbt-manual', title: 'DBT Skills Training Manual', authors: 'Marsha M. Linehan', group: 'psychology', kind: 'clinical-manual', evidence: 'evidence-based-treatment', use: { tr: 'Duygu yönetimi', en: 'Emotion management' } },
  { id: 'linehan-dbt-handouts', title: 'DBT Skills Training Handouts and Worksheets', authors: 'Marsha M. Linehan', group: 'psychology', kind: 'client-workbook', evidence: 'evidence-based-treatment', use: { tr: 'İnteraktif egzersizler', en: 'Interactive exercises' } },
  { id: 'miller-mi', title: 'Motivational Interviewing', authors: 'William R. Miller, Stephen Rollnick', group: 'psychology', kind: 'clinical-manual', evidence: 'evidence-based-treatment', use: { tr: 'Etkili görüşme ve değişim motivasyonu', en: 'Effective conversation and motivation for change' } },
  { id: 'mind-over-mood', title: 'Mind Over Mood', authors: 'Dennis Greenberger, Christine A. Padesky', group: 'psychology', kind: 'client-workbook', evidence: 'evidence-based-treatment', use: { tr: 'Düşünce günlüğü', en: 'Thought records' } },
  { id: 'gross-handbook', title: 'Handbook of Emotion Regulation', authors: 'James J. Gross, Brett Q. Ford (eds.)', group: 'psychology', kind: 'academic-handbook', evidence: 'research-synthesis', use: { tr: 'Duygusal süreçlerin derinlemesine analizi', en: 'In-depth analysis of emotional processes' } },
  { id: 'happiness-trap', title: 'The Happiness Trap', authors: 'Russ Harris', group: 'psychology', kind: 'popular', evidence: 'practitioner', use: { tr: 'Günlük hayatta ACT teknikleri', en: 'ACT techniques in daily life' } },
  { id: 'attached', title: 'Attached', authors: 'Amir Levine, Rachel Heller', group: 'psychology', kind: 'popular', evidence: 'popular-interpretive', use: { tr: 'Bağlanma ve ilişkiler', en: 'Attachment and relationships' } },
  { id: 'feist-personality', title: 'Theories of Personality', authors: 'Jess Feist et al.', group: 'psychology', kind: 'textbook', evidence: 'theoretical', use: { tr: 'Kişilik kuramları', en: 'Personality theories' } },

  { id: 'bandura-slt', title: 'Social Learning Theory', authors: 'Albert Bandura', group: 'character', kind: 'academic-theory', evidence: 'theoretical', use: { tr: 'Gözlem yoluyla öğrenme', en: 'Learning by observation' } },
  { id: 'goffman-presentation', title: 'The Presentation of Self in Everyday Life', authors: 'Erving Goffman', group: 'character', kind: 'academic-theory', evidence: 'theoretical', use: { tr: 'Sosyal kimlik ve davranış', en: 'Social identity and behaviour' } },
  { id: 'stanislavski-actors-work', title: "An Actor's Work", authors: 'Konstantin Stanislavski', group: 'character', kind: 'craft', evidence: 'practitioner', use: { tr: 'Karakter analizi ve rol pratiği', en: 'Character analysis and role practice' } },
  { id: 'mckee-character', title: 'Character', authors: 'Robert McKee', group: 'character', kind: 'craft', evidence: 'practitioner', use: { tr: 'Karakter motivasyonları', en: 'Character motivation' } },
  { id: 'charisma-myth', title: 'The Charisma Myth', authors: 'Olivia Fox Cabane', group: 'character', kind: 'popular', evidence: 'popular-interpretive', use: { tr: 'Karizma ve sosyal duruş', en: 'Charisma and social presence' } },
  { id: 'nvc', title: 'Nonviolent Communication', authors: 'Marshall B. Rosenberg', group: 'character', kind: 'popular', evidence: 'practitioner', use: { tr: 'Etkili iletişim', en: 'Effective communication' } },
  { id: 'difficult-conversations', title: 'Difficult Conversations', authors: 'Douglas Stone, Bruce Patton, Sheila Heen', group: 'character', kind: 'popular', evidence: 'practitioner', use: { tr: 'Zor konuşmaları yönetme', en: 'Handling difficult conversations' } },
  { id: 'never-split', title: 'Never Split the Difference', authors: 'Chris Voss', group: 'character', kind: 'popular', evidence: 'practitioner', use: { tr: 'Müzakere pratiği', en: 'Negotiation practice' } },
  { id: 'peak', title: 'Peak', authors: 'Anders Ericsson, Robert Pool', group: 'character', kind: 'popular', evidence: 'research-synthesis', use: { tr: 'Sistematik beceri geliştirme', en: 'Systematic skill development' } },
  { id: 'atomic-habits', title: 'Atomic Habits', authors: 'James Clear', group: 'character', kind: 'popular', evidence: 'popular-interpretive', use: { tr: 'Davranışların alışkanlığa dönüşmesi', en: 'Turning behaviour into habit' } },
  { id: 'laws-human-nature', title: 'The Laws of Human Nature', authors: 'Robert Greene', group: 'character', kind: 'popular', evidence: 'popular-interpretive', use: { tr: 'İnsan davranışına ilişkin yorumlayıcı perspektifler', en: 'Interpretive perspectives on human behaviour' } },
  { id: 'pease-body-language', title: 'The Definitive Book of Body Language', authors: 'Allan & Barbara Pease', group: 'character', kind: 'popular', evidence: 'popular-interpretive', use: { tr: 'Beden dili üzerine eleştirel inceleme', en: 'Critical study of body language' } },
];

export const KIND_LABEL: Record<SourceKind, { tr: string; en: string }> = {
  'clinical-manual': { tr: 'Klinik el kitabı', en: 'Clinical manual' },
  'client-workbook': { tr: 'Danışan çalışma kitabı', en: 'Client workbook' },
  'academic-handbook': { tr: 'Akademik el kitabı', en: 'Academic handbook' },
  textbook: { tr: 'Ders kitabı', en: 'Textbook' },
  'academic-theory': { tr: 'Akademik kuram', en: 'Academic theory' },
  craft: { tr: 'Zanaat / oyunculuk', en: 'Craft / acting' },
  popular: { tr: 'Popüler kitap', en: 'Popular book' },
};

export const EVIDENCE_LABEL: Record<Evidence, { tr: string; en: string; tier: number }> = {
  'evidence-based-treatment': { tr: 'Kanıta dayalı tedavi yaklaşımı', en: 'Evidence-based treatment approach', tier: 1 },
  'research-synthesis': { tr: 'Araştırma derlemesi', en: 'Research synthesis', tier: 2 },
  theoretical: { tr: 'Kuramsal çerçeve', en: 'Theoretical framework', tier: 3 },
  practitioner: { tr: 'Uygulayıcı yöntemi', en: 'Practitioner method', tier: 4 },
  'popular-interpretive': { tr: 'Popüler / yorumlayıcı — eleştirel okuyun', en: 'Popular / interpretive — read critically', tier: 5 },
};

/** Match an imported book to a catalog entry by title words (and author surname when present). */
export function matchCatalog(title: string, author: string): CatalogEntry | null {
  const t = fold(title);
  const a = fold(author);
  let best: { e: CatalogEntry; score: number } | null = null;
  for (const e of CATALOG) {
    const words = fold(e.title).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const hit = words.filter((w) => t.includes(w)).length / words.length;
    const surname = fold(e.authors).split(/[^a-z]+/).filter((w) => w.length > 3);
    const authorHit = a && surname.some((s) => a.includes(s)) ? 0.25 : 0;
    const score = hit + authorHit;
    if (score >= 0.85 && (!best || score > best.score)) best = { e, score };
  }
  return best?.e ?? null;
}
