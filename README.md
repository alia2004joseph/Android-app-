# Alia — 100% Offline Android Voice Assistant

## Architecture Highlights
- **Zero INTERNET permission**: `AndroidManifest.xml` explicitly removes `android.permission.INTERNET` via `tools:node="remove"`.
- **Zero Accounts or API Keys**: Uses open-source **Sherpa-ONNX Keyword Spotting** (3.3M Zipformer) for `"Hey Alia"` and **Vosk** for the 10-second offline command window.
- **Two-Stage Low Battery Pipeline**:
  1. `AliaListeningService` (`START_STICKY`, `foregroundServiceType="microphone"`, zero screen wakelocks) runs `WakeWordEngine` continuously.
  2. When `onWakeWordDetected()` fires, Alia plays a soft wake chime + vibration, shows a Siri-style floating glow over any app, opens `VoskCommandRecognizer` for up to **10 seconds** (closing immediately once you speak), speaks an offline reply, and returns to sleep.
- **Progressive One-by-One Permissions**:
  - First launch requests **only** `RECORD_AUDIO`.
  - `READ_CONTACTS` + `CALL_PHONE` are requested only when saying `"Call [contact]"`.
  - `SCHEDULE_EXACT_ALARM` is requested only when setting an alarm.

## Building an APK
1. **Easiest (GitHub Actions)**: Push to GitHub and open the **Actions** tab—the workflow automatically downloads `sherpa-onnx-2.0.4.aar`, the 3.3M English KWS model (with `HEY ALIA` tokenized), and `vosk-model-small-en-us-0.15`, then outputs `alia-android-apk`.
2. **Release Signing for Play Protect**: Copy `keystore.properties.example` to `keystore.properties` and generate a release keystore (`keytool -genkeypair ...`) to build a signed release APK.
