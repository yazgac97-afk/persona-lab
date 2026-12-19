# Persona Lab

A personal psychology, behavioral-intelligence and character-development workstation. It is bilingual (Türkçe / English) and runs on Windows and Android from one codebase.

> Persona Lab is an AI tool for reflection and learning. It is not a therapist, it does not diagnose, and it is not an emergency service. In an emergency in Turkey, call **112**.

## What works in this version (v0.1 — Phase 1 + 2)

- **App shell**: four themes (Graphite Dark, Midnight Blue, Clean Light, Warm Minimal), Inter / IBM Plex Mono, a collapsible sidebar (Ctrl+B), a command palette (Ctrl+K), page shortcuts (Ctrl+Alt+1…7), mobile bottom navigation, and layouts for both Z Fold screens.
- **TR / EN** throughout, with Turkish written as Turkish and Turkish casing handled correctly.
- **Psychology Studio** (text):
  - Eight modes: Reflective, Socratic, Analytical, Emotional support, Relationship, Performance, Free, and Custom (style, depth, directness, questions, length, citations).
  - TR / EN / mixed conversation, switchable mid-session.
  - Optional structured session (check-in → topics → conversation → reflection → exercise → summary).
  - Answers can draw on your library with citations, and on approved memory.
  - Private session mode.
  - An editable session report at the end. Its observations go to the dashboard as *proposed* interpretations, and only memories you tick are saved.
- **Safety layer**: a local TR/EN check shows a support panel with 112. The safety rules are part of every prompt.
- **Knowledge Library + RAG**:
  - Formats: PDF, EPUB, DOCX, TXT/MD, HTML, SRT/VTT.
  - Real PDF page labels, chapter detection from the outline or from headings, and semantic chunking.
  - Duplicate detection by file and by text.
  - Hybrid search: BM25 plus on-device vectors, fused with RRF, with optional TR↔EN query translation and AI re-ranking.
  - Cited answers ("book · author · chapter · p.") that say so when the library does not hold the answer.
  - Cross-book comparison, OCR of scanned pages with Claude, and a 22-title starter catalog with evidence labels.
- **Reader** with an AI sidebar: explain, quiz, flashcards, compare theories, save concept, practical exercise, and questions about the selection.
- **Dashboard**: mood check-ins and timeline, goals, possible patterns (confirm / edit / reject / delete), emotion vocabulary, recurring themes, insights, weekly view.
- **Journal**: free, stress and examine entries. Encrypted, local only, never sent to AI.
- **Memory manager**: view, edit, disable, export and permanently delete. Every memory has a source, dates, status, category and privacy level. Sharing between modules is off by default.
- **Flashcards** with spaced repetition. No streaks or guilt mechanics.
- **Settings**:
  - Keys are kept in the OS vault, with a connection test.
  - Models come from the API.
  - Token usage, user-entered prices and a monthly limit.
  - PIN and auto-lock.
  - Export all and delete all.

Modules of later phases (Voice Studio, Character Lab, Behavioral DNA, Roleplay, Response Lab, Speaking Coach, Training Center, Research) appear in the sidebar with their scope and phase. They have no non-functional buttons. See `docs/ARCHITECTURE.md`.

## Install (end user)

Download from the repo's **Releases** page:
- `PersonaLab-<version>.apk`: open it on the phone and allow "install unknown apps". Updates install over it and keep your data.
- `PersonaLab-<version>-Windows-Setup.exe`: per-user installer, no admin needed.
- `PersonaLab-<version>-Windows.zip`: a portable single `.exe`.

Windows builds are not code-signed. If SmartScreen appears, choose **More info → Run anyway**.

Then go to **Settings → AI providers** and paste your Anthropic API key. For semantic search, open **Library → Turn on semantic search** on a book. The first time, this downloads a ~120 MB model, once.

## Develop

Requires Node 22.

```bash
npm ci                 # ELECTRON_SKIP_BINARY_DOWNLOAD=1 if you don't need the desktop shell
npm run dev            # browser dev server (keys held in tab memory only)
npm test               # 49 unit + integration tests
npm run typecheck
npm run build          # production web build → dist/
npm run electron:dev   # build + run the Windows/desktop shell
```

### Windows installer
```bash
npm run dist:win       # → release/Persona Lab-<v>-setup.exe and -portable.exe
```

### Android APK
```bash
npm run android:sync   # build + copy into android/
cd android && ./gradlew assembleRelease   # → android/app/build/outputs/apk/release/app-release.apk
```
The APK is signed with the sideload key in `android/app/pl-sideload.keystore`. Updates keep the same signature and your data. For Play Store distribution, set `PL_KEYSTORE`, `PL_STORE_PASSWORD`, `PL_KEY_ALIAS` and `PL_KEY_PASSWORD` (see `.env.example`).

CI (`.github/workflows/build.yml`) runs the typecheck and tests on every push to `main`. It then builds the APK and the Windows packages and publishes them as one release named `v0.1.<run>`.

### macOS / iOS
Not part of v0.1 (Phase 7). The code is ready for both:
- **macOS**: `electron-builder --mac`, run on a Mac.
- **iOS**: `npx cap add ios`, then a Swift port of the `PlNative` plugin using the Keychain. This needs Xcode and an Apple developer account for signing.

## Providers and costs

| Purpose | Provider | Needed for | Cost |
|---|---|---|---|
| Conversation, analysis, reports, OCR, query translation, re-ranking | Anthropic Messages API (your key) | Studio, library answers, reader tools | Per token, at Anthropic's current price list. Enter the prices in Settings to see estimates and set a monthly limit. |
| Embeddings | On-device (transformers.js, multilingual E5 small) | Semantic search | Free; one-time ~120 MB download. |
| Voice | ElevenLabs (your key) | Phase 3 | Per ElevenLabs plan. |

Prices are not built into the app because they change.

## Data

Everything is stored on the device. Sensitive data is encrypted with a key held in the OS vault. **Settings → My data** exports everything as JSON or deletes everything. Text you send to the AI is handled under the provider's own policy.
