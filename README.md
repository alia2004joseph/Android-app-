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
   - **Vosk Offline (Grammar + Smart Fallback)**: Constrains decoding to Alia's everyday command vocabulary plus granted local contact names & `[unk]`, waits `1100ms` across pauses (extending to `2100ms` on unfinished phrases like *"set timer for"* or *"call"*), and ranks N-best hypotheses.
   - **Vosk Offline (Open Vocabulary)**: Full small English model decoding without grammar constraints.
   - **Android On-Device (API 31+)**: Strictly checks `SpeechRecognizer.isOnDeviceRecognitionAvailable()` and uses `createOnDeviceSpeechRecognizer()`; never falls back to cloud speech.
4. **Local Contact Resolver & Aliases (`ContactResolver`)**:
   - Aggregates multiple phone numbers per contact identity.
   - Ranks across saved aliases (*"When I say Chris, I mean Christopher"*), exact/prefix/token matches, edit distance, and phonetic similarity.
   - Automatically dials only clear high-confidence single-number matches; asks for clarification or number choice when ambiguous.

## Optional Accent Experiment: Indian-English Vosk Model
`vosk-model-small-en-in-0.4` (~36 MB, Apache 2.0) exists on Alpha Cephei and can be tested for Ugandan/Commonwealth English vowels if desired. To test it without modifying the default `en-us` build:
1. Replace the download URL in `.github/workflows/build-apk.yml`:
   - `https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip`
2. Extract `vosk-model-small-en-in-0.4` into `app/src/main/assets/model-en-us` and bump `uuid` to `alia-vosk-small-en-in-0.4`.

## Real-Device Test Checklist
Run these repeatable checks on the physical Android phone:
1. Quiet room vs noisy room wake test (`"Hey Alia"` and solo `"Alia"`, 10 attempts each at 0.3m and 1.5m).
2. Rapid command without pausing: `"Hey Alia turn on the light"`.
3. Natural commands: `"Alia, could you switch on my flashlight?"`, `"How much battery do I have left?"`, `"Can you open WhatsApp for me?"`.
4. Contact disambiguation & alias memory: `"When I say Chris, I mean Christopher"`, `"Call Joseph"` (verify ambiguous prompt appears and never auto-dials blindly).
5. Mic recovery: place/receive a normal phone call and verify Alia resumes wake listening afterward.
6. Reboot persistence: restart the phone and verify the foreground notification resumes automatically.
