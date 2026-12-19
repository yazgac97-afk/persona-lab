# Persona Lab — Architecture

Status: Phase 1 + Phase 2 implemented (v0.1). Later phases are listed at the end with what they will add.

## 1. Decisions

| Area | Spec recommendation | Chosen for v0.1 | Why |
|---|---|---|---|
| UI | TypeScript + React | TypeScript + React 18 (Vite) | One codebase for every target. |
| Android | Expo / React Native | **Capacitor 8** wrapping the same React app | The same code runs on Windows, Android and the web with no second UI tree. Capacitor + GitHub Actions is already a working APK pipeline on this GitHub account. React Native would mean writing and maintaining a second UI. |
| Desktop | Tauri | **Electron** | Electron's `safeStorage` (Windows DPAPI) and the main-process network layer give a simple, auditable vault and request proxy. The Electron build already works with the Windows CI runners used for the other apps. Tauri remains an option if bundle size becomes a priority. |
| Backend | FastAPI/Node + PostgreSQL + pgvector | **No server. Local-first.** IndexedDB, encrypted at rest; in-memory BM25 + on-device vectors | The owner chose on-device storage. Nothing personal leaves the device except the text sent to the AI provider to answer a request. With no server there is nothing to host, patch or secure. |
| Vector DB | pgvector or equivalent | Vectors in IndexedDB; brute-force cosine | A personal library (≈20–50 books) is tens of thousands of chunks, which is well within brute-force speed on phone and desktop. |
| Embeddings | provider | **On-device**: transformers.js + `Xenova/multilingual-e5-small` (ONNX, q8) | There is no OpenAI key, and Anthropic has no embeddings endpoint. The model is multilingual (TR↔EN) and runs locally, and book text never leaves the device for indexing. |
| Reasoning | Anthropic Claude | Anthropic Messages API, streaming | Model ids come from `GET /v1/models` and are never hard-coded. |
| Voice | OpenAI Realtime / ElevenLabs / Azure | ElevenLabs (Phase 3) | The owner has an ElevenLabs key. Its key is already stored in the vault and test endpoints are allow-listed. |

## 2. Security model

```
 ┌──────────── renderer / WebView (React) ────────────┐        ┌──── native side ────┐
 │ UI, RAG, prompts, IndexedDB (AES-GCM sealed)       │  IPC / │ Electron main  or   │ ──https──▶ api.anthropic.com
 │ never sees API keys                                │ plugin │ Android PlNative     │ ──https──▶ api.elevenlabs.io
 └────────────────────────────────────────────────────┘        │ • OS vault          │
                                                                │ • adds auth headers │
                                                                │ • endpoint allowlist│
                                                                └─────────────────────┘
```

- **API keys**: Windows uses DPAPI via Electron `safeStorage`, in `%APPDATA%/Persona Lab/vault.json`. Android uses an AES-256-GCM key in the Android Keystore, with the ciphertext in private SharedPreferences. Keys are decrypted only in native code. The page can only see whether a key is present and its last 4 characters.
- **Requests**: only an allowlist of provider endpoints can be called through the bridge (`src/platform/native.ts`, mirrored in `electron/main.cjs` and `PlNative.java`).
- **Data at rest**: a random 32-byte data key is kept in the same vault. Sensitive stores (conversations, messages, reports, memories, journal, moods, goals, observations, concepts) are sealed per record with AES-256-GCM and a random IV. Library text (your imported books) is not personal data and is stored in clear for fast search.
- **Renderer hardening** (Electron): contextIsolation, sandbox, no Node, a fixed preload API, navigation locked to bundled files, and only the microphone permission allowed.
- **Android**: `FLAG_SECURE` hides the app from screenshots and the recent-apps preview.
- **App lock**: optional PIN (PBKDF2-SHA256, 200k iterations) and auto-lock after idle or background time.
- **Journal** entries are never sent to any AI provider.
- **Browser dev mode** (`npm run dev`): keys live only in the tab's memory and requests use Anthropic's browser-access header. This is for development only.

No "zero retention" or regulatory-compliance claim is made. Provider-side retention follows the provider's own policy and the user's account settings.

## 3. Modules (v0.1)

| Path | What it does |
|---|---|
| `src/platform/native.ts` | Bridge: vault, data key, provider requests (Electron / Android / web). |
| `src/core/db.ts` | IndexedDB with per-record AES-GCM for sensitive stores; export / wipe. |
| `src/core/ai.ts` | Streaming client (SSE parser), model discovery, usage accounting, monthly limit, JSON helper. |
| `src/core/settings.ts`, `lock.ts`, `srs.ts` | Settings, PIN / auto-lock, SM-2 spaced repetition. |
| `src/studio/*` | Psychology Studio: 8 modes, TR/EN/mixed, structured session phases, safety layer, session reports, history. |
| `src/memory/*` | Personal Intelligence Memory: scopes, categories, privacy levels, confirmation, cross-module rule. |
| `src/library/*` | Ingest (PDF/EPUB/DOCX/TXT/MD/HTML/SRT/VTT), chunking, BM25, RRF fusion, on-device vectors, AI query translation and re-ranking, cited answers, OCR with Claude vision, catalog, reader with AI sidebar. |
| `src/dashboard/*` | Mood timeline, goals, possible patterns (confirm / reject / edit / delete), emotion vocabulary, recurring themes, weekly view, journal. |
| `src/ui/*` | Shell, 4 themes, command palette (Ctrl+K), shortcuts, mobile bottom navigation, honest "planned" pages. |

### Retrieval pipeline
1. Optional AI translation of the query (TR↔EN) adds a second keyword query.
2. BM25 runs over folded text: dotted and dotless I and diacritics are folded, stopwords in both languages are dropped, and prefix-6 stemming is applied.
3. When vectors exist, the multilingual E5 query embedding is compared to all passages by cosine.
4. Reciprocal Rank Fusion (k = 60) merges the lists. Optional Claude re-ranking reorders the top 20.
5. A sufficiency check uses query-term coverage and the best cosine score. The answer prompt also requires the model to say plainly when the library does not hold the answer.
6. Citations: `[S#]` markers map to book · author · chapter · page. Page numbers appear only when the PDF has real page labels. EPUB, DOCX, HTML and TXT have no fixed pages, so citations name the chapter.

### Safety
- `assessRisk()` is a deterministic TR + EN phrase check on every user message. When it fires, a support panel appears at once with 112, Turkey's single emergency number, independently of the AI.
- Every system prompt carries the safety rules: no diagnosis, no medication advice, crisis handling, no reinforcement of delusions, no dependency, and no individual financial, legal or medical advice.
- Observations are always labelled as possible interpretations and must be confirmed by the user.

## 4. Database migrations
The IndexedDB schema is versioned (`DB_VERSION` in `src/core/db.ts`). `onupgradeneeded` creates any missing stores and indexes. A future schema change bumps the version and adds an upgrade step there. Existing records are never rewritten without an explicit migration.

## 5. Testing
`npm test` runs 49 tests (Vitest, with jsdom and fake-indexeddb). They cover:
- SSE parsing
- streaming and usage
- typed errors for a missing key, an unavailable provider and the monthly limit
- encryption at rest, including a check that a wrong key fails
- memory permissions and permanent deletion
- PIN
- export and delete-all
- TR/EN folding and BM25
- chunking without page invention or chapter crossing
- RRF
- citation parsing and labels
- catalog matching
- duplicate detection
- EPUB, DOCX, HTML and subtitle extraction
- safety detection in TR and EN
- prompt rules
- i18n completeness and placeholder parity, and Turkish casing

Not covered in CI: running the embedding model, which needs a network download, and on-device UI tests for Android and Windows.

## 6. Roadmap
- **Phase 3 — Voice**: live bidirectional voice with VAD, turn-taking, barge-in, push-to-talk, transcription and subtitles, device selection, ElevenLabs Turkish voices, and a Voice Studio covering samples, latency, cost and fallback.
- **Phase 4 — Character Intelligence Lab**: dossiers, uploads of authorised material with timestamps, the scene timeline, and Behavioral DNA.
- **Phase 5 — Roleplay simulator, Response Lab, Speaking Coach** (waveform and measurable speech features only).
- **Phase 6 — Training Center** (7/14/30/90-day programmes), **Research mode** (PubMed / Cochrane etc. with prompt-injection protection), and cross-module analytics.
- **Phase 7 — Security review, performance, end-to-end tests on devices, macOS/iOS packaging.**

Any release that makes clinical or therapeutic claims needs professional clinical review first.
