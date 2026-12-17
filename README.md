# Alia — 100% Offline Android Voice Assistant

## Architecture Highlights
- **Zero INTERNET permission**: `AndroidManifest.xml` explicitly removes `android.permission.INTERNET` via `tools:node="remove"`.
- **Two-Stage Low Battery Pipeline**:
  1. `AliaListeningService` (`START_STICKY`, `foregroundServiceType="microphone"`, zero screen wakelocks) runs `WakeWordEngine` (Porcupine) continuously.
  2. When `onWakeWordDetected()` fires, Porcupine stops briefly to free the microphone, `VoskCommandRecognizer` opens for a strict **5-second** command window, `LocalIntentMatcher` executes the command locally, and the service returns to sleep.
- **Progressive One-by-One Permissions**:
  - First launch requests **only** `RECORD_AUDIO`.
  - `READ_CONTACTS` + `CALL_PHONE` are requested only when saying `"Call [contact]"`.
  - `SCHEDULE_EXACT_ALARM` is requested only when setting an alarm.

## Before Building in Android Studio or GitHub Actions
1. Copy `local.properties.example` to `local.properties` and set `PICOVOICE_ACCESS_KEY` (or add `PICOVOICE_ACCESS_KEY` as a GitHub Actions Repository Secret).
2. Download your `hey_alia_android.ppn` wake-word file from Picovoice Console and place it at `app/src/main/assets/hey_alia_android.ppn`.
3. Download `vosk-model-small-en-us-0.15` and place its contents inside `app/src/main/assets/model-en-us/`.
4. Copy `keystore.properties.example` to `keystore.properties` and generate a release keystore (`keytool -genkeypair ...`) so Google Play Protect recognizes your signed release APK.
