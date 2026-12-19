import { useT } from '../i18n';
import { useSettings } from '../core/settings';
import { PAGES, type PageId } from './routes';

/** Honest placeholder for modules of later phases: scope and phase, no fake controls. */
const SCOPE: Partial<Record<PageId, { tr: string[]; en: string[] }>> = {
  voice: {
    tr: ['Eller serbest, bas-konuş ve sürekli konuşma modları; ses etkinliği algılama ve doğal sıra alma', 'Konuşurken araya girilebilen yapay zekâ sesi, anında mikrofon kapatma, duraklat/sürdür', 'Canlı transkripsiyon, altyazılar, giriş/çıkış cihazı seçimi, Bluetooth kulaklık', 'ElevenLabs ile doğal Türkçe ses; ses örnekleri, hız ve ifade ayarı, gecikme ve maliyet izleme, yedek sağlayıcı'],
    en: ['Hands-free, push-to-talk and continuous modes; voice activity detection and natural turn-taking', 'Interruptible AI speech, instant mic mute, pause/resume', 'Live transcription, subtitles, input/output device selection, Bluetooth headsets', 'Natural Turkish voice with ElevenLabs; voice samples, speed and expressiveness, latency and cost monitoring, fallback provider'],
  },
  character: {
    tr: ['Karakter, yapım, bölüm, sahne ve hedef özellikleri girme', 'Kullanma hakkın olan klip, görüntü, altyazı ve transkriptleri yükleme; zaman damgalı referanslar', 'Kişilik ve motivasyon, iletişim tarzı, fiziksel duruş, tepkiler; gözlem ile yorumun ayrılması', 'Aktarılabilir beceriler / bağlama bağlı davranışlar / sinemasal abartı / kaçınılacak davranışlar'],
    en: ['Enter character, work, episode, scene and desired traits', 'Upload clips, images, subtitles and transcripts you are authorised to use; timestamped references', 'Personality and motivation, communication style, physical presence, responses; observation kept apart from interpretation', 'Transferable skills / context-dependent behaviours / cinematic exaggeration / behaviours to avoid'],
  },
  dna: {
    tr: ['Birden çok karakter dosyasından beceri seçip kendi gelişim profilini oluşturma', 'Her beceri için kaynak karakter, ilgili kavram, faydalar, sınırlar, uygun durumlar, antrenman yöntemi ve ilerleme', 'Bilimsel temeli olmayan uyum yüzdeleri yok'],
    en: ['Pick skills from several character dossiers into your own development profile', 'For each skill: source character, related concept, benefits, limits, suitable situations, training method and progress', 'No compatibility percentages without a validated basis'],
  },
  roleplay: {
    tr: ['Toplantı, müzakere, sosyal tanışma, eleştiriye cevap, sınır koyma gibi gerçekçi senaryolar', 'Senaryoya bağlı kalmayan, söylediğine tepki veren dinamik karşı taraf; yazılı ve sesli', 'Açık, betimleyici değerlendirme ölçütleriyle geri bildirim; Başlangıç → Uzman ve Öngörülemez zorluk'],
    en: ['Realistic scenarios: meetings, negotiation, meeting someone, responding to criticism, setting boundaries', 'A dynamic counterpart that reacts to what you say; written and spoken', 'Feedback with transparent, descriptive rubrics; Beginner → Expert and Unpredictable difficulty'],
  },
  response: {
    tr: ['Birinin sana söylediğini gir; sakin, net, esprili, diplomatik, iddialı, sıcak ve ikna edici özgün cevap seçenekleri', 'Her cevabın neyi ilettiği, riskleri ve farklı bağlamlara uyarlanması', 'Cevabı mikrofonla prova etme'],
    en: ['Enter what someone said; original calm, concise, witty, diplomatic, assertive, warm and persuasive alternatives', 'What each response communicates, its risks, and how to adapt it', 'Rehearse the response with the microphone'],
  },
  coach: {
    tr: ['Yalnızca açık izninle kayıt analizi: konuşma hızı, dolgu sözcükler, duraklamalar, cümle uzunluğu, ses düzeyi, tekrar', 'Dalga formu ve zaman çizelgesi; önceki kayıtlarla karşılaştırma', 'Sesten kişilik, dürüstlük ya da ruh hâli tahmini yok; kamera ile duruş pratiği isteğe bağlı ve varsayılan olarak kapalı'],
    en: ['Recording analysis only with your explicit permission: speaking rate, fillers, pauses, sentence length, volume, repetition', 'Waveform and timeline; comparison with earlier recordings', 'No personality, honesty or mood estimates from voice; camera posture practice optional and off by default'],
  },
  training: {
    tr: ['Günlük mikro egzersizler, haftalık beceri programları, 7/14/30/90 gün ve özel süreli programlar', 'Senaryo temelli antrenman, quiz, aktif hatırlama, aralıklı tekrar, gerçek hayat görevleri', 'Suçluluk yaratan seriler ya da bağımlılık mekanikleri yok'],
    en: ['Daily micro-exercises, weekly skill programmes, 7/14/30/90-day and custom programmes', 'Scenario-based training, quizzes, active recall, spaced repetition, real-world assignments', 'No guilt-driven streaks or addictive mechanics'],
  },
  research: {
    tr: ['PubMed, Cochrane, APA, NICE, WHO ve akademik dizinlerde güncel araştırma', 'Çalışmaları karşılaştırma, yöntem ve sınırlılıkları açıklama, tıklanabilir kaynaklar, kütüphaneye kaydetme', 'Özel günlük, hafıza ve konuşmalar açık onayın olmadan arama sağlayıcılarına gönderilmez'],
    en: ['Current research across PubMed, Cochrane, APA, NICE, WHO and scholarly indexes', 'Compare studies, explain methods and limitations, clickable citations, save to the library', 'Private journal, memory and conversations are never sent to search providers without explicit approval'],
  },
};

export function Planned({ page }: { page: PageId }) {
  const t = useT();
  const s = useSettings();
  const def = PAGES.find((p) => p.id === page)!;
  const scope = SCOPE[page];
  return (
    <div className="page narrow">
      <div className="panel">
        <div className="panel-h">{t(def.label)}<span className="spacer" /><span className="tag accent">{t('plannedPhase', { n: def.planned ?? 0 })}</span></div>
        <div className="panel-b col">
          <b>{t('plannedTitle')}</b>
          <div className="muted small">{t('plannedBody')}</div>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{(scope?.[s.lang] ?? []).map((x) => <li key={x} style={{ marginBottom: 4 }}>{x}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}
