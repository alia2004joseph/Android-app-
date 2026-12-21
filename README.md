# Alia — 100% Offline Android Voice Assistant

## Architecture & Privacy Guarantees
- **Zero INTERNET permission**: `AndroidManifest.xml` explicitly removes `android.permission.INTERNET` via `tools:node="remove"`. Voice audio, transcripts, and contacts never leave your phone.
- **No Raw Audio Storage**: Audio stays strictly in RAM (`PcmPreRollBuffer`) and is discarded immediately after recognition.
- **Opt-In Text Debug Log**: Disabled by default. When enabled in **Diagnostics**, only recognized text candidates and matched intent names are appended locally to `filesDir/alia_voice_debug.txt`.
- **Progressive Permissions**:
  - First launch requests **only** `RECORD_AUDIO` (followed gently by `POST_NOTIFICATIONS` on Android 13+).
  - `READ_CONTACTS` + `CALL_PHONE` are requested only when placing a voice call.
  - `SCHEDULE_EXACT_ALARM` is requested only when setting an alarm.
  - `RECEIVE_BOOT_COMPLETED` restarts `AliaListeningService` after reboot when mic permission is granted and the user did not manually pause via notification swipe.

## Reliable Offline Voice Pipeline
1. **Continuous Mic + 1.5s Rolling Pre-Roll Buffer (`PcmPreRollBuffer`)**:
   - Keeps one `AudioRecord` open across wake detection and command capture.
   - Attaches hardware `AutomaticGainControl` when available plus software gain normalization for quiet devices.
   - Self-heals if `AudioRecord.read()` returns errors or repeated zeros (e.g., phone calls or mic contention), updating UI state honestly (`Mic Recovering...`).
   - Captures audio spoken immediately after `"Hey Alia"` / `"Alia"` before chime/overlay setup finishes, eliminating clipped opening words.
2. **Wake-Word Calibration (`WakeWordEngine`)**:
   - Keeps both `"Hey Alia"` and solo `"Alia"`, while removing noisy loose entries (`HEY LIA`, `HEY LEA`, `ELIA`).
   - Supports **Quiet Room (0.12)**, **Balanced (0.15)**, **Noisy Space (0.21)** presets and custom threshold calibration in **Voice & Diagnostics**.
3. **Offline Engine Abstraction (`CommandRecognitionEngine`)**:
   - **Auto Offline (Default)**: Uses Android 12+ `createOnDeviceSpeechRecognizer()` when `SpeechRecognizer.isOnDeviceRecognitionAvailable()` is true (strictly on-device, zero cloud fallback); otherwise uses Vosk Grammar with automatic open-vocabulary retry.
   - **Vosk Offline (Grammar + Open Retry)**: Constrains decoding to Alia's everyday commands, local contact names, installed app names, custom nicknames & `[unk]`, waits `1100ms` across pauses (extending to `2100ms` on unfinished phrases), and guards `220ms` past the wake chime. If grammar decoding misses or returns an unmatched intent, Alia automatically re-decodes the buffered in-RAM utterance PCM with open-vocabulary Vosk—no need to repeat yourself.
   - **Vosk Offline (Open Vocabulary)**: Full small English model decoding without grammar constraints.
   - **Android On-Device (API 31+)**: Strictly checks `SpeechRecognizer.isOnDeviceRecognitionAvailable()` and uses `createOnDeviceSpeechRecognizer()`; never falls back to cloud speech.
4. **Dynamic Installed App Discovery & Close-App (`InstalledAppResolver`)**:
   - Uses a policy-safe `<queries>` `MAIN` + `LAUNCHER` intent (no `QUERY_ALL_PACKAGES` permission) to discover launchable apps locally and cache them in memory.
   - Ranks spoken names with custom local app nicknames, built-in phonetic mishearing aliases (e.g., *"what's up"* / *"what app"* → **WhatsApp**), token overlap, Levenshtein/Jaro-Winkler similarity, and phonetic keys.
   - Supports *"close app"*, *"exit"*, *"minimize"*, and *"go home"* via `ACTION_MAIN` + `CATEGORY_HOME` with zero extra permissions.
5. **Local Contact Resolver & Nicknames (`ContactResolver`)**:
   - Aggregates multiple phone numbers per contact identity.
   - Ranks across saved aliases (*"When I say Chris, I mean Christopher"*), exact/prefix/token matches, edit distance, and phonetic similarity.
   - Automatically dials only clear high-confidence single-number matches; asks for clarification or number choice when ambiguous.
   - Supports local app nicknames (*"When I say chats, open WhatsApp"*) stored strictly on-device in `SharedPreferences`.
6. **Custom Wake Words, Offline Music Player, Brightness & Voice Picker**:
   - **Custom Wake Words**: Choose from 5 built-in presets (*Hey Alia & Alia*, *Hey Alia*, *Hey Nova*, *Hey Buddy*, *Hey Jarvis*) or type a custom phrase tokenized 100% offline via `CustomWakeWordEncoder` using the exported `bpe_pieces.txt` table, with automatic rollback to *Hey Alia & Alia* on error.
   - **Offline Music Search & Built-In Player**: Scans local songs via `MediaStore` (requests `READ_MEDIA_AUDIO` / `READ_EXTERNAL_STORAGE` only when used), fuzzy/phonetic matches titles & artists, plays directly via `AliaMusicPlayer` (Pause, Resume, Next, Previous, Stop + automatic ducking during voice commands), and hands off to installed music apps via `MEDIA_PLAY_FROM_SEARCH` when no local match is found.
   - **Screen Brightness & Offline Voice Picker**: Adjusts brightness by voice (requests `WRITE_SETTINGS` only when used) and lets you pick Default, Female, Male, or a specific installed offline `TextToSpeech` voice (with pitch fallback if only one English voice is installed).
7. **Lean Per-CPU Release APKs**:
   - Builds R8-shrunk **`Alia-arm64-v8a.apk`** (modern 64-bit phones, 2018+) and **`Alia-armeabi-v7a.apk`** (older 32-bit phones), dropping unused `x86`/`x86_64` libraries and duplicate fp32 ONNX files while keeping the exact same cached signing key for seamless updates.

## Optional Accent Experiment: Indian-English Vosk Model
`vosk-model-small-en-in-0.4` (~36 MB, Apache 2.0) exists on Alpha Cephei and can be tested for Ugandan/Commonwealth English vowels if desired. To test it without modifying the default `en-us` build:
1. Replace the download URL in `.github/workflows/build-apk.yml`:
   - `https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip`
2. Extract `vosk-model-small-en-in-0.4` into `app/src/main/assets/model-en-us` and bump `uuid` to `alia-vosk-small-en-in-0.4`.

## Real-Device Test Checklist
Run these repeatable checks on the physical Android phone:
1. Quiet room vs noisy room wake test (`"Hey Alia"` and solo `"Alia"`, 10 attempts each at 0.3m and 1.5m).
2. Rapid command without pausing: `"Hey Alia turn on the light"`.
3. Natural commands: `"Alia, could you switch on my flashlight?"`, `"How much battery do I have left?"`, `"Can you open WhatsApp for me?"`, `"Close app"`, `"Go home"`.
4. Misheard app names & nicknames: `"When I say chats, open WhatsApp"`, `"Open what's up"`, `"Open TikTok"`.
5. Contact disambiguation & alias memory: `"When I say Chris, I mean Christopher"`, `"Call Joseph"` (verify ambiguous prompt appears and never auto-dials blindly).
6. Mic recovery: place/receive a normal phone call and verify Alia resumes wake listening afterward.
7. Reboot persistence: restart the phone and verify the foreground notification resumes automatically.
