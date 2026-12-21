import { AndroidProjectFile } from '../../types/alia';

export const MANIFEST_AND_BUILD_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/AndroidManifest.xml',
    name: 'AndroidManifest.xml',
    category: 'manifest',
    language: 'xml',
    summary:
      'Zero-INTERNET manifest (stripped via tools:node="remove"), progressive permissions, BOOT_COMPLETED persistence, API 30+ <queries>, and foregroundServiceType="microphone".',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <!--
      PLAY PROTECT & PRIVACY GUARANTEE:
      Alia NEVER requests INTERNET permission. We explicitly remove it here
      with tools:node="remove" so no third-party library manifest merger can
      silently inject INTERNET into the final APK.
    -->
    <uses-permission
        android:name="android.permission.INTERNET"
        tools:node="remove" />

    <!-- Asked ONLY on first open with explanation: "Alia needs mic to listen for Hey Alia offline." -->
    <uses-permission android:name="android.permission.RECORD_AUDIO" />

    <!-- Required for background listening notification & Android 14+ mic foreground service -->
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />

    <!-- Resume background wake listening cleanly after device reboot -->
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />

    <!-- Optional Siri-style floating glow over other apps (granted in Settings when enabled) -->
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />

    <!-- Asked ONLY when user says "Call [contact]" -->
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="android.permission.CALL_PHONE" />

    <!-- Asked ONLY when user sets an alarm -->
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="com.android.alarm.permission.SET_ALARM" />

    <!-- Asked ONLY when user searches/plays local songs saved on the device -->
    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
    <uses-permission
        android:name="android.permission.READ_EXTERNAL_STORAGE"
        android:maxSdkVersion="32" />

    <!-- Asked ONLY when user adjusts screen brightness by voice (one-time Android Settings toggle) -->
    <uses-permission
        android:name="android.permission.WRITE_SETTINGS"
        tools:ignore="ProtectedPermissions" />

    <!-- Opened by Step 1 of Battery Setup screen (Unrestricted / Don't optimize) -->
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />

    <!-- Android 11+ (API 30) package visibility for launching everyday offline apps & shortcuts -->
    <queries>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
        <package android:name="com.google.android.youtube" />
        <package android:name="org.telegram.messenger" />
        <package android:name="com.android.chrome" />
        <intent>
            <action android:name="android.media.action.IMAGE_CAPTURE" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SET_ALARM" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SET_TIMER" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SHOW_ALARMS" />
        </intent>
        <intent>
            <action android:name="android.intent.action.DIAL" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_MESSAGING" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_CALCULATOR" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_GALLERY" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_MUSIC" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
        <intent>
            <action android:name="android.media.action.MEDIA_PLAY_FROM_SEARCH" />
        </intent>
    </queries>

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="Alia"
        android:supportsRtl="true"
        android:theme="@style/Theme.Alia">

        <!-- Single Activity UI built in Jetpack Compose -->
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <!--
          Always-on wake-word Foreground Service.
          Uses START_STICKY, NO screen wakelock, and stops cleanly if notification is swiped away.
        -->
        <service
            android:name=".service.AliaListeningService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="microphone" />

        <!-- Auto-resumes AliaListeningService after reboot if mic permission was granted -->
        <receiver
            android:name=".service.AliaBootReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>

    </application>
</manifest>
`,
  },
  {
    path: 'app/build.gradle.kts',
    name: 'app/build.gradle.kts',
    category: 'gradle',
    language: 'gradle',
    summary:
      'Android 8.0+ (API 26) config with Compose BOM, Sherpa-ONNX offline KWS AAR, Vosk offline SDK, JUnit4 unit tests, and release keystore signing.',
    content: `import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreProps = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "com.alia.assistant"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.alia.assistant"
        minSdk = 26 // Android 8.0 Oreo+ for broad Tecno, Infinix, Itel, and Samsung support
        targetSdk = 34
        val ciRun = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()
        versionCode = ciRun ?: 1
        versionName = if (ciRun != null) "1.0.\$ciRun" else "1.0.0"
    }

    signingConfigs {
        create("release") {
            if (keystoreProps.containsKey("storeFile")) {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a")
            isUniversalApk = false
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (keystoreProps.containsKey("storeFile")) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    buildFeatures {
        compose = true
    }

    androidResources {
        noCompress += listOf("onnx", "model", "bpe")
    }

    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.14"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.06.00")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    // 100% open-source offline Sherpa-ONNX KWS AAR (placed in app/libs/ by CI or locally)
    implementation(files("libs/sherpa-onnx-2.0.4.aar"))

    // 100% offline Vosk speech recognizer
    implementation("com.alphacephei:vosk-android:0.3.47")

    // Pure JVM unit tests for PreRollBuffer, ContactResolver, and LocalIntentMatcher
    testImplementation("junit:junit:4.13.2")
}
`,
  },
  {
    path: '.github/workflows/build-apk.yml',
    name: 'build-apk.yml',
    category: 'gradle',
    language: 'properties',
    summary:
      'GitHub Actions workflow that generates pruned Sherpa-ONNX Alia/Hey Alia keywords, downloads Vosk offline model, runs JVM unit tests, and publishes the APK.',
    content: `name: Build Alia Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: write

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Cache Android Debug Keystore (Consistent App Updates)
        uses: actions/cache@v4
        with:
          path: ~/.android/debug.keystore
          key: alia-debug-keystore-v1

      - name: Ensure Consistent Debug Keystore
        run: |
          mkdir -p ~/.android
          if [ ! -f ~/.android/debug.keystore ]; then
            keytool -genkeypair -v -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
          fi

      - name: Download Sherpa-ONNX AAR & Offline Voice Models
        run: |
          set -e
          mkdir -p app/libs app/src/main/assets
          curl -fsSL -o app/libs/sherpa-onnx-2.0.4.aar "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-2.0.4.aar"

          curl -fsSL -o kws-model.tar.bz2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2"
          python3 -c "import tarfile; tarfile.open('kws-model.tar.bz2','r:bz2').extractall('app/src/main/assets/')"
          rm -rf kws-model.tar.bz2 app/src/main/assets/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01/test_wavs

          # Generate default + preset Sherpa-ONNX keyword files and export plain-text bpe_pieces.txt
          # so Kotlin CustomWakeWordEncoder can tokenize user-typed phrases 100% offline with zero protobuf deps.
          python3 -m venv /tmp/alia-py
          /tmp/alia-py/bin/pip install --quiet sentencepiece
          /tmp/alia-py/bin/python - <<'PY'
          import os, sentencepiece as spm

          model_dir = 'app/src/main/assets/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01'
          sp = spm.SentencePieceProcessor(model_file=f'{model_dir}/bpe.model')
          with open(f'{model_dir}/tokens.txt', encoding='utf-8') as f:
              sym = {line.split()[0] for line in f if line.strip()} - {'<blk>', '<sos/eos>', '<unk>'}

          def encode_lines(groups):
              lines = []
              seen = set()
              for phrases, manuals, score, tag in groups:
                  for seq in [sp.encode(p, out_type=str) for p in phrases] + [m.split() for m in manuals]:
                      joined = ' '.join(seq)
                      if seq and all(t in sym for t in seq) and (joined, tag) not in seen:
                          seen.add((joined, tag))
                          lines.append(f'{joined} :{score} {tag}')
              return '\\n'.join(lines) + '\\n'

          hey_phrases = ['HEY ALIA', 'HEY ALIYAH', 'HEY AALIYAH', 'HEY ALEA', 'HEY ALYA', 'HI ALIA', 'OK ALIA', 'HEY ALINA']
          hey_manual = ['▁HE Y ▁A L IA', '▁HE Y ▁A L I A', '▁HE Y ▁A LI Y A', '▁HE Y ▁A LE A']
          solo_phrases = ['ALIA', 'ALIYAH', 'AALIYAH', 'ALEA', 'ALYA']
          solo_manual = ['▁A L IA', '▁A L I A', '▁A LI Y A', '▁A LE A']

          presets = {
              'keywords.txt': encode_lines([
                  (hey_phrases, hey_manual, '2.0', '@HEY_ALIA'),
                  (solo_phrases, solo_manual, '1.6', '@ALIA'),
              ]),
              'keywords_hey_alia.txt': encode_lines([
                  (hey_phrases, hey_manual, '2.0', '@HEY_ALIA'),
              ]),
              'keywords_hey_nova.txt': encode_lines([
                  (['HEY NOVA', 'HI NOVA', 'OK NOVA'], [], '2.0', '@HEY_NOVA'),
              ]),
              'keywords_hey_buddy.txt': encode_lines([
                  (['HEY BUDDY', 'HI BUDDY', 'OK BUDDY'], [], '2.0', '@HEY_BUDDY'),
              ]),
              'keywords_hey_jarvis.txt': encode_lines([
                  (['HEY JARVIS', 'HI JARVIS', 'OK JARVIS'], [], '2.0', '@HEY_JARVIS'),
              ]),
          }
          for filename, content in presets.items():
              assert content.strip(), f'Empty preset keyword file: {filename}'
              with open(f'{model_dir}/{filename}', 'w', encoding='utf-8') as f:
                  f.write(content)
          print('Generated presets:', ', '.join(presets.keys()))

          # Export compact BPE piece/score table for offline pure-Kotlin custom wake-word tokenization
          piece_lines = []
          for idx in range(sp.get_piece_size()):
              piece = sp.id_to_piece(idx)
              if piece in sym:
                  score = sp.get_score(idx)
                  piece_lines.append(f'{piece}\\t{score:.6f}')
          with open(f'{model_dir}/bpe_pieces.txt', 'w', encoding='utf-8') as f:
              f.write('\\n'.join(piece_lines) + '\\n')
          print(f'Exported {len(piece_lines)} BPE pieces to bpe_pieces.txt')

          # Prune unused duplicate full-precision .onnx files ONLY when matching .int8.onnx files exist
          for role in ('encoder', 'decoder', 'joiner'):
              int8_files = [fn for fn in os.listdir(model_dir) if fn.startswith(role) and fn.endswith('.int8.onnx')]
              if int8_files:
                  for fn in os.listdir(model_dir):
                      if fn.startswith(role) and fn.endswith('.onnx') and not fn.endswith('.int8.onnx'):
                          os.remove(os.path.join(model_dir, fn))
                          print('Pruned duplicate fp32 ONNX:', fn)
          print('Remaining KWS files:', sorted(os.listdir(model_dir)))
          PY
          rm -rf /tmp/alia-py

          # Default small US English model (see README.md for optional vosk-model-small-en-in-0.4 testing)
          curl -fsSL -o vosk-model.zip "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip"
          unzip -q vosk-model.zip -d vosk-tmp
          rm -rf app/src/main/assets/model-en-us
          mv vosk-tmp/vosk-model-small-en-us-0.15 app/src/main/assets/model-en-us
          echo "alia-vosk-small-en-us-0.15" > app/src/main/assets/model-en-us/uuid
          rm -rf vosk-model.zip vosk-tmp

      - name: Configure Release Signing With Consistent Cached Keystore
        run: |
          cat > keystore.properties <<EOF
          storeFile=\${HOME}/.android/debug.keystore
          storePassword=android
          keyAlias=androiddebugkey
          keyPassword=android
          EOF

      - name: Accept Android SDK Licenses
        run: |
          if [ -n "\${ANDROID_HOME:-}" ] && [ -x "\${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" ]; then
            yes | "\${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null 2>&1 || true
          fi

      - name: Setup Gradle 8.7
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'

      - name: Run Unit Tests & Build Shrunk Per-CPU Release APKs
        run: |
          set -o pipefail
          gradle testDebugUnitTest assembleRelease --stacktrace --no-daemon 2>&1 | tee build.log || {
            python3 - <<'PY' || true
          import glob, xml.etree.ElementTree as ET
          for path in sorted(glob.glob('app/build/test-results/testDebugUnitTest/TEST-*.xml')):
              root = ET.parse(path).getroot()
              for tc in root.findall('testcase'):
                  fail = tc.find('failure')
                  if fail is None:
                      fail = tc.find('error')
                  if fail is not None:
                      msg = (fail.attrib.get('message') or fail.text or '').strip().splitlines()[0]
                      print(f"::error::FAIL {tc.attrib.get('classname')}.{tc.attrib.get('name')}: {msg}")
          PY
            grep -E "^e: |FAILURE:|What went wrong|Caused by:|Execution failed" -A 3 build.log | head -n 40 | while IFS= read -r line; do
              echo "::error::$line"
            done
            exit 1
          }
          echo "=== Built Release APK Sizes ==="
          ls -lh app/build/outputs/apk/release/*.apk

      - name: Upload Per-CPU APK Artifacts
        uses: actions/upload-artifact@v4
        with:
          name: alia-android-apks
          path: app/build/outputs/apk/release/*.apk
          compression-level: 0

      - name: Publish Direct Per-CPU APK Downloads (No ZIP)
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          mkdir -p dist-apks
          cp app/build/outputs/apk/release/app-arm64-v8a-release.apk dist-apks/Alia-arm64-v8a.apk
          cp app/build/outputs/apk/release/app-armeabi-v7a-release.apk dist-apks/Alia-armeabi-v7a.apk
          ls -lh dist-apks/
          if ! gh release view latest >/dev/null 2>&1; then
            gh release create latest dist-apks/Alia-arm64-v8a.apk dist-apks/Alia-armeabi-v7a.apk --title "Alia Offline Assistant APK" --notes "Install Alia-arm64-v8a.apk on most modern phones (2018+). Use Alia-armeabi-v7a.apk only for older 32-bit Android phones."
          else
            gh release upload latest dist-apks/Alia-arm64-v8a.apk dist-apks/Alia-armeabi-v7a.apk --clobber
          fi
`,
  },
  {
    path: 'app/src/main/res/values/themes.xml',
    name: 'themes.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Dark obsidian Material theme referenced by AndroidManifest.xml (@style/Theme.Alia).',
    content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.Alia" parent="android:Theme.Material.NoActionBar">
        <item name="android:statusBarColor">#0E091A</item>
        <item name="android:navigationBarColor">#171128</item>
    </style>
</resources>
`,
  },
  {
    path: 'app/src/main/res/values/colors.xml',
    name: 'colors.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Launcher icon obsidian purple background color.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#171128</color>
</resources>
`,
  },
  {
    path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
    name: 'ic_launcher_foreground.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Vector microphone launcher foreground icon for API 26+.',
    content: `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#A78BFA"
        android:pathData="M54,32c-4.42,0 -8,3.58 -8,8v14c0,4.42 3.58,8 8,8s8,-3.58 8,-8V40c0,-4.42 -3.58,-8 -8,-8z" />
    <path
        android:fillColor="#F3F0FF"
        android:pathData="M67,54c0,7.18 -5.82,13 -13,13s-13,-5.82 -13,-13h-4c0,8.72 6.56,15.91 15,16.89V78h4v-7.11c8.44,-0.98 15,-8.17 15,-16.89h-4z" />
</vector>
`,
  },
  {
    path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    name: 'ic_launcher.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Adaptive launcher icon definition (API 26+).',
    content: `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`,
  },
  {
    path: 'gradle/wrapper/gradle-wrapper.properties',
    name: 'gradle-wrapper.properties',
    category: 'gradle',
    language: 'properties',
    summary: 'Pins Gradle 8.7 for Android Studio and GitHub Actions.',
    content: `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`,
  },
  {
    path: 'gradle.properties',
    name: 'gradle.properties',
    category: 'gradle',
    language: 'properties',
    summary: 'Enables AndroidX (required by Jetpack Compose and Core KTX) and configures Gradle JVM memory.',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.enableJetifier=true
kotlin.code.style=official
`,
  },
  {
    path: 'build.gradle.kts',
    name: 'build.gradle.kts (Root)',
    category: 'gradle',
    language: 'gradle',
    summary: 'Top-level Gradle build configuration.',
    content: `plugins {
    id("com.android.application") version "8.5.0" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`,
  },
  {
    path: 'settings.gradle.kts',
    name: 'settings.gradle.kts',
    category: 'gradle',
    language: 'gradle',
    summary: 'Gradle repositories including Maven Central for Vosk and AndroidX.',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "AliaOfflineAssistant"
include(":app")
`,
  },
  {
    path: 'app/proguard-rules.pro',
    name: 'proguard-rules.pro',
    category: 'gradle',
    language: 'properties',
    summary: 'Hardened keep rules for Sherpa-ONNX JNI, Vosk, JNA, and native callbacks in R8-shrunk release builds.',
    content: `-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclasseswithmembernames class * {
    native <methods>;
}
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keep class org.vosk.** { *; }
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-dontwarn com.sun.jna.**
-dontwarn org.vosk.**
-dontwarn com.k2fsa.sherpa.onnx.**
`,
  },
  {
    path: 'keystore.properties.example',
    name: 'keystore.properties.example',
    category: 'gradle',
    language: 'properties',
    summary: 'Release signing template to sign Alia cleanly for Play Protect.',
    content: `# Copy to keystore.properties to build signed release APKs for Play Protect
storeFile=alia-release.jks
storePassword=CHANGE_ME
keyAlias=alia
keyPassword=CHANGE_ME
`,
  },
  {
    path: 'README.md',
    name: 'README.md',
    category: 'docs',
    language: 'markdown',
    summary:
      'Architecture, zero-internet privacy design, offline engines, contact resolver, wake calibration, and real-device test guide.',
    content: `# Alia — 100% Offline Android Voice Assistant

## Architecture & Privacy Guarantees
- **Zero INTERNET permission**: \`AndroidManifest.xml\` explicitly removes \`android.permission.INTERNET\` via \`tools:node="remove"\`. Voice audio, transcripts, and contacts never leave your phone.
- **No Raw Audio Storage**: Audio stays strictly in RAM (\`PcmPreRollBuffer\`) and is discarded immediately after recognition.
- **Opt-In Text Debug Log**: Disabled by default. When enabled in **Diagnostics**, only recognized text candidates and matched intent names are appended locally to \`filesDir/alia_voice_debug.txt\`.
- **Progressive Permissions**:
  - First launch requests **only** \`RECORD_AUDIO\` (followed gently by \`POST_NOTIFICATIONS\` on Android 13+).
  - \`READ_CONTACTS\` + \`CALL_PHONE\` are requested only when placing a voice call.
  - \`SCHEDULE_EXACT_ALARM\` is requested only when setting an alarm.
  - \`RECEIVE_BOOT_COMPLETED\` restarts \`AliaListeningService\` after reboot when mic permission is granted and the user did not manually pause via notification swipe.

## Reliable Offline Voice Pipeline
1. **Continuous Mic + 1.5s Rolling Pre-Roll Buffer (\`PcmPreRollBuffer\`)**:
   - Keeps one \`AudioRecord\` open across wake detection and command capture.
   - Attaches hardware \`AutomaticGainControl\` when available plus software gain normalization for quiet devices.
   - Self-heals if \`AudioRecord.read()\` returns errors or repeated zeros (e.g., phone calls or mic contention), updating UI state honestly (\`Mic Recovering...\`).
   - Captures audio spoken immediately after \`"Hey Alia"\` / \`"Alia"\` before chime/overlay setup finishes, eliminating clipped opening words.
2. **Wake-Word Calibration (\`WakeWordEngine\`)**:
   - Keeps both \`"Hey Alia"\` and solo \`"Alia"\`, while removing noisy loose entries (\`HEY LIA\`, \`HEY LEA\`, \`ELIA\`).
   - Supports **Quiet Room (0.12)**, **Balanced (0.15)**, **Noisy Space (0.21)** presets and custom threshold calibration in **Voice & Diagnostics**.
3. **Offline Engine Abstraction (\`CommandRecognitionEngine\`)**:
   - **Auto Offline (Default)**: Uses Android 12+ \`createOnDeviceSpeechRecognizer()\` when \`SpeechRecognizer.isOnDeviceRecognitionAvailable()\` is true (strictly on-device, zero cloud fallback); otherwise uses Vosk Grammar with automatic open-vocabulary retry.
   - **Vosk Offline (Grammar + Open Retry)**: Constrains decoding to Alia's everyday commands, local contact names, installed app names, custom nicknames & \`[unk]\`, waits \`1100ms\` across pauses (extending to \`2100ms\` on unfinished phrases), and guards \`220ms\` past the wake chime. If grammar decoding misses or returns an unmatched intent, Alia automatically re-decodes the buffered in-RAM utterance PCM with open-vocabulary Vosk—no need to repeat yourself.
   - **Vosk Offline (Open Vocabulary)**: Full small English model decoding without grammar constraints.
   - **Android On-Device (API 31+)**: Strictly checks \`SpeechRecognizer.isOnDeviceRecognitionAvailable()\` and uses \`createOnDeviceSpeechRecognizer()\`; never falls back to cloud speech.
4. **Dynamic Installed App Discovery & Close-App (\`InstalledAppResolver\`)**:
   - Uses a policy-safe \`<queries>\` \`MAIN\` + \`LAUNCHER\` intent (no \`QUERY_ALL_PACKAGES\` permission) to discover launchable apps locally and cache them in memory.
   - Ranks spoken names with custom local app nicknames, built-in phonetic mishearing aliases (e.g., *"what's up"* / *"what app"* → **WhatsApp**), token overlap, Levenshtein/Jaro-Winkler similarity, and phonetic keys.
   - Supports *"close app"*, *"exit"*, *"minimize"*, and *"go home"* via \`ACTION_MAIN\` + \`CATEGORY_HOME\` with zero extra permissions.
5. **Local Contact Resolver & Nicknames (\`ContactResolver\`)**:
   - Aggregates multiple phone numbers per contact identity.
   - Ranks across saved aliases (*"When I say Chris, I mean Christopher"*), exact/prefix/token matches, edit distance, and phonetic similarity.
   - Automatically dials only clear high-confidence single-number matches; asks for clarification or number choice when ambiguous.
   - Supports local app nicknames (*"When I say chats, open WhatsApp"*) stored strictly on-device in \`SharedPreferences\`.
6. **Custom Wake Words, Offline Music Player, Brightness & Voice Picker**:
   - **Custom Wake Words**: Choose from 5 built-in presets (*Hey Alia & Alia*, *Hey Alia*, *Hey Nova*, *Hey Buddy*, *Hey Jarvis*) or type a custom phrase tokenized 100% offline via \`CustomWakeWordEncoder\` using the exported \`bpe_pieces.txt\` table, with automatic rollback to *Hey Alia & Alia* on error.
   - **Offline Music Search & Built-In Player**: Scans local songs via \`MediaStore\` (requests \`READ_MEDIA_AUDIO\` / \`READ_EXTERNAL_STORAGE\` only when used), fuzzy/phonetic matches titles & artists, plays directly via \`AliaMusicPlayer\` (Pause, Resume, Next, Previous, Stop + automatic ducking during voice commands), and hands off to installed music apps via \`MEDIA_PLAY_FROM_SEARCH\` when no local match is found.
   - **Screen Brightness & Offline Voice Picker**: Adjusts brightness by voice (requests \`WRITE_SETTINGS\` only when used) and lets you pick Default, Female, Male, or a specific installed offline \`TextToSpeech\` voice (with pitch fallback if only one English voice is installed).
7. **Lean Per-CPU Release APKs**:
   - Builds R8-shrunk **\`Alia-arm64-v8a.apk\`** (modern 64-bit phones, 2018+) and **\`Alia-armeabi-v7a.apk\`** (older 32-bit phones), dropping unused \`x86\`/\`x86_64\` libraries and duplicate fp32 ONNX files while keeping the exact same cached signing key for seamless updates.

## Optional Accent Experiment: Indian-English Vosk Model
\`vosk-model-small-en-in-0.4\` (~36 MB, Apache 2.0) exists on Alpha Cephei and can be tested for Ugandan/Commonwealth English vowels if desired. To test it without modifying the default \`en-us\` build:
1. Replace the download URL in \`.github/workflows/build-apk.yml\`:
   - \`https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip\`
2. Extract \`vosk-model-small-en-in-0.4\` into \`app/src/main/assets/model-en-us\` and bump \`uuid\` to \`alia-vosk-small-en-in-0.4\`.

## Real-Device Test Checklist
Run these repeatable checks on the physical Android phone:
1. Quiet room vs noisy room wake test (\`"Hey Alia"\` and solo \`"Alia"\`, 10 attempts each at 0.3m and 1.5m).
2. Rapid command without pausing: \`"Hey Alia turn on the light"\`.
3. Natural commands: \`"Alia, could you switch on my flashlight?"\`, \`"How much battery do I have left?"\`, \`"Can you open WhatsApp for me?"\`, \`"Close app"\`, \`"Go home"\`.
4. Misheard app names & nicknames: \`"When I say chats, open WhatsApp"\`, \`"Open what's up"\`, \`"Open TikTok"\`.
5. Contact disambiguation & alias memory: \`"When I say Chris, I mean Christopher"\`, \`"Call Joseph"\` (verify ambiguous prompt appears and never auto-dials blindly).
6. Mic recovery: place/receive a normal phone call and verify Alia resumes wake listening afterward.
7. Reboot persistence: restart the phone and verify the foreground notification resumes automatically.
`,
  },
];
