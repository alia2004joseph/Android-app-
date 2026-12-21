import { AndroidProjectFile } from '../../types/alia';

export const VOICE_ENGINE_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/com/alia/assistant/voice/AliaSettingsStore.kt',
    name: 'AliaSettingsStore.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Local SharedPreferences store for wake sensitivity presets, offline speech engine mode, local contact aliases, and opt-in text-only diagnostic logging.',
    content: `package com.alia.assistant.voice

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class WakeSensitivityPreset(
    val id: String,
    val label: String,
    val threshold: Float,
    val description: String
) {
    QUIET("quiet", "Quiet Room", 0.12f, "Tighter threshold to avoid false triggers indoors"),
    BALANCED("balanced", "Balanced", 0.15f, "Recommended everyday balance for Hey Alia and Alia"),
    NOISY("noisy", "Noisy Space", 0.21f, "Higher threshold when fans, traffic, or TV are nearby"),
    CUSTOM("custom", "Custom", 0.15f, "Manual Sherpa-ONNX keyword threshold");

    companion object {
        fun fromId(id: String?): WakeSensitivityPreset =
            entries.firstOrNull { it.id == id } ?: BALANCED
    }
}

enum class RecognitionEngineMode(
    val id: String,
    val label: String,
    val description: String
) {
    AUTO_OFFLINE(
        "auto_offline",
        "Auto Offline (On-Device → Vosk)",
        "Uses Android On-Device (API 31+) when available, else Vosk Grammar + Open Retry"
    ),
    VOSK_GRAMMAR(
        "vosk_grammar",
        "Vosk Offline (Grammar + Open Retry)",
        "Constrains decoding to commands, apps & contacts; retries open vocab on misses"
    ),
    VOSK_OPEN(
        "vosk_open",
        "Vosk Offline (Open Vocabulary)",
        "Unconstrained small English offline speech decoding"
    ),
    ANDROID_ON_DEVICE(
        "android_on_device",
        "Android On-Device (API 31+)",
        "Uses local system on-device recognizer when installed, else Vosk"
    );

    companion object {
        fun fromId(id: String?): RecognitionEngineMode =
            entries.firstOrNull { it.id == id } ?: AUTO_OFFLINE
    }
}

data class ContactAlias(
    val spokenAlias: String,
    val targetContactName: String
)

data class AppAlias(
    val spokenAlias: String,
    val targetAppName: String,
    val packageName: String = ""
)

enum class WakeWordPreset(
    val id: String,
    val label: String,
    val assetKeywordsFile: String?
) {
    HEY_ALIA_BOTH("hey_alia_both", "Hey Alia & Alia", "keywords.txt"),
    HEY_ALIA("hey_alia", "Hey Alia", "keywords_hey_alia.txt"),
    HEY_NOVA("hey_nova", "Hey Nova", "keywords_hey_nova.txt"),
    HEY_BUDDY("hey_buddy", "Hey Buddy", "keywords_hey_buddy.txt"),
    HEY_JARVIS("hey_jarvis", "Hey Jarvis", "keywords_hey_jarvis.txt"),
    CUSTOM("custom", "Custom phrase", null);

    companion object {
        fun fromId(id: String?): WakeWordPreset =
            entries.firstOrNull { it.id == id } ?: HEY_ALIA_BOTH
    }
}

enum class TtsVoiceMode(
    val id: String,
    val label: String
) {
    DEFAULT("default", "System Default"),
    FEMALE("female", "Female"),
    MALE("male", "Male");

    companion object {
        fun fromId(id: String?): TtsVoiceMode =
            entries.firstOrNull { it.id == id } ?: DEFAULT
    }
}

object AliaSettingsStore {
    private const val PREFS_NAME = "alia_voice_prefs"
    private const val KEY_SENSITIVITY_PRESET = "wake_sensitivity_preset"
    private const val KEY_CUSTOM_THRESHOLD = "wake_custom_threshold"
    private const val KEY_WAKE_PRESET = "wake_word_preset"
    private const val KEY_CUSTOM_WAKE_PHRASE = "wake_word_custom_phrase"
    private const val KEY_TTS_VOICE_MODE = "tts_voice_mode"
    private const val KEY_TTS_VOICE_NAME = "tts_voice_name"
    private const val KEY_ENGINE_MODE = "recognition_engine_mode"
    private const val KEY_TEXT_DEBUG_LOG = "text_debug_logging_enabled"
    private const val KEY_CONTACT_ALIASES = "contact_aliases_json"
    private const val KEY_APP_ALIASES = "app_aliases_json"
    private const val KEY_STOPPED_BY_SWIPE = "stopped_by_notification_swipe"
    private const val DEBUG_LOG_FILE = "alia_voice_debug.txt"
    private const val MAX_LOG_BYTES = 64 * 1024L

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getSensitivityPreset(context: Context): WakeSensitivityPreset =
        WakeSensitivityPreset.fromId(prefs(context).getString(KEY_SENSITIVITY_PRESET, WakeSensitivityPreset.BALANCED.id))

    fun setSensitivityPreset(context: Context, preset: WakeSensitivityPreset) {
        prefs(context).edit().putString(KEY_SENSITIVITY_PRESET, preset.id).apply()
    }

    fun getCustomThreshold(context: Context): Float =
        prefs(context).getFloat(KEY_CUSTOM_THRESHOLD, 0.15f).coerceIn(0.05f, 0.45f)

    fun setCustomThreshold(context: Context, threshold: Float) {
        prefs(context).edit()
            .putString(KEY_SENSITIVITY_PRESET, WakeSensitivityPreset.CUSTOM.id)
            .putFloat(KEY_CUSTOM_THRESHOLD, threshold.coerceIn(0.05f, 0.45f))
            .apply()
    }

    fun getEffectiveThreshold(context: Context): Float {
        val preset = getSensitivityPreset(context)
        return if (preset == WakeSensitivityPreset.CUSTOM) {
            getCustomThreshold(context)
        } else {
            preset.threshold
        }
    }

    fun getWakeWordPreset(context: Context): WakeWordPreset =
        WakeWordPreset.fromId(prefs(context).getString(KEY_WAKE_PRESET, WakeWordPreset.HEY_ALIA_BOTH.id))

    fun setWakeWordPreset(context: Context, preset: WakeWordPreset) {
        prefs(context).edit().putString(KEY_WAKE_PRESET, preset.id).apply()
    }

    fun getCustomWakePhrase(context: Context): String =
        prefs(context).getString(KEY_CUSTOM_WAKE_PHRASE, "").orEmpty().trim()

    fun setCustomWakePhrase(context: Context, phrase: String) {
        prefs(context).edit()
            .putString(KEY_WAKE_PRESET, WakeWordPreset.CUSTOM.id)
            .putString(KEY_CUSTOM_WAKE_PHRASE, phrase.trim())
            .apply()
    }

    fun getActiveWakeDisplayLabel(context: Context): String {
        val preset = getWakeWordPreset(context)
        return if (preset == WakeWordPreset.CUSTOM) {
            getCustomWakePhrase(context).ifBlank { WakeWordPreset.HEY_ALIA_BOTH.label }
        } else {
            preset.label
        }
    }

    fun getTtsVoiceMode(context: Context): TtsVoiceMode =
        TtsVoiceMode.fromId(prefs(context).getString(KEY_TTS_VOICE_MODE, TtsVoiceMode.DEFAULT.id))

    fun setTtsVoiceMode(context: Context, mode: TtsVoiceMode) {
        prefs(context).edit()
            .putString(KEY_TTS_VOICE_MODE, mode.id)
            .putString(KEY_TTS_VOICE_NAME, "")
            .apply()
    }

    fun getTtsVoiceName(context: Context): String =
        prefs(context).getString(KEY_TTS_VOICE_NAME, "").orEmpty().trim()

    fun setTtsVoiceName(context: Context, voiceName: String) {
        prefs(context).edit().putString(KEY_TTS_VOICE_NAME, voiceName.trim()).apply()
    }

    fun getEngineMode(context: Context): RecognitionEngineMode =
        RecognitionEngineMode.fromId(prefs(context).getString(KEY_ENGINE_MODE, RecognitionEngineMode.AUTO_OFFLINE.id))

    fun setEngineMode(context: Context, mode: RecognitionEngineMode) {
        prefs(context).edit().putString(KEY_ENGINE_MODE, mode.id).apply()
    }

    fun isTextDebugLoggingEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_TEXT_DEBUG_LOG, false)

    fun setTextDebugLoggingEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_TEXT_DEBUG_LOG, enabled).apply()
    }

    fun wasStoppedByNotificationSwipe(context: Context): Boolean =
        prefs(context).getBoolean(KEY_STOPPED_BY_SWIPE, false)

    fun setStoppedByNotificationSwipe(context: Context, stopped: Boolean) {
        prefs(context).edit().putBoolean(KEY_STOPPED_BY_SWIPE, stopped).apply()
    }

    fun getAliases(context: Context): List<ContactAlias> {
        val raw = prefs(context).getString(KEY_CONTACT_ALIASES, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val alias = obj.optString("alias").trim()
                    val target = obj.optString("target").trim()
                    if (alias.isNotEmpty() && target.isNotEmpty()) {
                        add(ContactAlias(alias, target))
                    }
                }
            }
        }.getOrDefault(emptyList())
    }

    fun saveAlias(context: Context, spokenAlias: String, targetContactName: String) {
        val cleanAlias = spokenAlias.trim()
        val cleanTarget = targetContactName.trim()
        if (cleanAlias.isEmpty() || cleanTarget.isEmpty()) return

        val updated = getAliases(context)
            .filterNot { it.spokenAlias.equals(cleanAlias, ignoreCase = true) }
            .toMutableList()
        updated.add(ContactAlias(cleanAlias, cleanTarget))

        val arr = JSONArray()
        for (item in updated) {
            arr.put(
                JSONObject().apply {
                    put("alias", item.spokenAlias)
                    put("target", item.targetContactName)
                }
            )
        }
        prefs(context).edit().putString(KEY_CONTACT_ALIASES, arr.toString()).apply()
    }

    fun removeAlias(context: Context, spokenAlias: String) {
        val updated = getAliases(context)
            .filterNot { it.spokenAlias.equals(spokenAlias.trim(), ignoreCase = true) }
        val arr = JSONArray()
        for (item in updated) {
            arr.put(
                JSONObject().apply {
                    put("alias", item.spokenAlias)
                    put("target", item.targetContactName)
                }
            )
        }
        prefs(context).edit().putString(KEY_CONTACT_ALIASES, arr.toString()).apply()
    }

    fun getAppAliases(context: Context): List<AppAlias> {
        val raw = prefs(context).getString(KEY_APP_ALIASES, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val alias = obj.optString("alias").trim()
                    val target = obj.optString("target").trim()
                    val pkg = obj.optString("packageName").trim()
                    if (alias.isNotEmpty() && target.isNotEmpty()) {
                        add(AppAlias(alias, target, pkg))
                    }
                }
            }
        }.getOrDefault(emptyList())
    }

    fun saveAppAlias(
        context: Context,
        spokenAlias: String,
        targetAppName: String,
        packageName: String = ""
    ) {
        val cleanAlias = spokenAlias.trim()
        val cleanTarget = targetAppName.trim()
        if (cleanAlias.isEmpty() || cleanTarget.isEmpty()) return

        val updated = getAppAliases(context)
            .filterNot { it.spokenAlias.equals(cleanAlias, ignoreCase = true) }
            .toMutableList()
        updated.add(AppAlias(cleanAlias, cleanTarget, packageName.trim()))

        val arr = JSONArray()
        for (item in updated) {
            arr.put(
                JSONObject().apply {
                    put("alias", item.spokenAlias)
                    put("target", item.targetAppName)
                    put("packageName", item.packageName)
                }
            )
        }
        prefs(context).edit().putString(KEY_APP_ALIASES, arr.toString()).apply()
    }

    fun removeAppAlias(context: Context, spokenAlias: String) {
        val updated = getAppAliases(context)
            .filterNot { it.spokenAlias.equals(spokenAlias.trim(), ignoreCase = true) }
        val arr = JSONArray()
        for (item in updated) {
            arr.put(
                JSONObject().apply {
                    put("alias", item.spokenAlias)
                    put("target", item.targetAppName)
                    put("packageName", item.packageName)
                }
            )
        }
        prefs(context).edit().putString(KEY_APP_ALIASES, arr.toString()).apply()
    }

    /**
     * Appends recognized text & intent summaries strictly locally when the user
     * has enabled text-only debug logging. Raw microphone audio is never saved.
     */
    fun appendDebugLog(context: Context, line: String) {
        if (!isTextDebugLoggingEnabled(context)) return
        runCatching {
            val file = File(context.filesDir, DEBUG_LOG_FILE)
            if (file.exists() && file.length() > MAX_LOG_BYTES) {
                val tail = file.readLines().takeLast(80).joinToString("\\n")
                file.writeText(tail + "\\n")
            }
            val stamp = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
            file.appendText("[\$stamp] \$line\\n")
        }
    }

    fun readDebugLog(context: Context): String = runCatching {
        val file = File(context.filesDir, DEBUG_LOG_FILE)
        if (!file.exists()) "" else file.readLines().takeLast(40).joinToString("\\n")
    }.getOrDefault("")

    fun clearDebugLog(context: Context) {
        runCatching {
            val file = File(context.filesDir, DEBUG_LOG_FILE)
            if (file.exists()) file.delete()
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/PcmPreRollBuffer.kt',
    name: 'PcmPreRollBuffer.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Pure-Kotlin thread-safe circular PCM ring buffer keeping ~1.5s of audio so speech immediately following Hey Alia is never clipped.',
    content: `package com.alia.assistant.voice

/**
 * Fixed-capacity circular PCM sample buffer (default 24,000 samples = 1.5s @ 16 kHz).
 * Audio stays strictly in RAM and wraps around safely without heap churn.
 */
class PcmPreRollBuffer(val capacitySamples: Int = 24_000) {

    init {
        require(capacitySamples > 0) { "capacitySamples must be positive" }
    }

    private val ring = ShortArray(capacitySamples)
    private var totalWritten: Long = 0L
    private var writePos: Int = 0

    @Synchronized
    fun currentCursor(): Long = totalWritten

    @Synchronized
    fun append(samples: ShortArray, count: Int = samples.size) {
        val n = count.coerceIn(0, samples.size)
        for (i in 0 until n) {
            ring[writePos] = samples[i]
            writePos++
            if (writePos == capacitySamples) {
                writePos = 0
            }
            totalWritten++
        }
    }

    /**
     * Extracts buffered PCM samples recorded from [startCursor] up to now in chronological order.
     */
    @Synchronized
    fun extractSince(startCursor: Long): ShortArray {
        val earliest = maxOf(0L, totalWritten - capacitySamples.toLong())
        val from = maxOf(startCursor, earliest)
        val available = (totalWritten - from).toInt()
        if (available <= 0) return ShortArray(0)

        val out = ShortArray(available)
        // Oldest valid sample sits at writePos when totalWritten >= capacitySamples, or 0 otherwise.
        val bufferOriginPos = if (totalWritten >= capacitySamples) writePos else 0
        val offsetFromEarliest = (from - earliest).toInt()
        var readIdx = (bufferOriginPos + offsetFromEarliest) % capacitySamples

        for (i in 0 until available) {
            out[i] = ring[readIdx]
            readIdx++
            if (readIdx == capacitySamples) {
                readIdx = 0
            }
        }
        return out
    }

    @Synchronized
    fun clear() {
        totalWritten = 0L
        writePos = 0
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/CommandRecognitionEngine.kt',
    name: 'CommandRecognitionEngine.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Clean offline speech recognition interface supporting Vosk grammar/open modes, Android on-device recognizer, and future local model hooks.',
    content: `package com.alia.assistant.voice

import android.content.Context

data class RecognitionCandidate(
    val text: String,
    val confidence: Float? = null
)

data class RecognitionOutcome(
    val engineName: String,
    val candidates: List<RecognitionCandidate>,
    val errorNote: String? = null
)

/**
 * Common abstraction for strictly offline command speech recognition engines.
 * No engine implementation transmits microphone audio over a network.
 */
interface CommandRecognitionEngine {
    val engineId: String
    val displayName: String
    fun isAvailable(context: Context): Boolean
}

/**
 * Documents offline acoustic model choices & optional future Whisper.cpp JNI integration
 * without hardcoding keys or altering the zero-INTERNET security model.
 */
object OfflineModelCatalog {
    const val DEFAULT_VOSK_MODEL = "vosk-model-small-en-us-0.15"
    const val OPTIONAL_IN_ACCENT_VOSK_MODEL = "vosk-model-small-en-in-0.4"
    const val WHISPER_CPP_FUTURE_HOOK = "whisper.cpp ggml-tiny.en (requires native JNI build; optional future plug-in)"
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/CustomWakeWordEncoder.kt',
    name: 'CustomWakeWordEncoder.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Pure-Kotlin offline SentencePiece/BPE Viterbi encoder that converts custom wake phrases into Sherpa-ONNX keywords.txt lines using bpe_pieces.txt.',
    content: `package com.alia.assistant.voice

import java.util.Locale

sealed class WakeWordEncodeResult {
    data class Success(
        val normalizedPhrase: String,
        val tokens: List<String>,
        val keywordsLine: String,
        val warning: String? = null
    ) : WakeWordEncodeResult()

    data class Invalid(val reason: String) : WakeWordEncodeResult()
}

/**
 * Pure Kotlin/JVM offline SentencePiece unigram tokenizer reading the plain-text
 * \`bpe_pieces.txt\` (\`<piece>\\t<score>\`) exported during CI builds.
 */
object CustomWakeWordEncoder {
    private const val SPACE_SYMBOL = '▁'
    private const val MIN_LETTERS = 4
    private const val MAX_WORDS = 4

    fun normalizePhrase(raw: String): String =
        raw.uppercase(Locale.US)
            .replace(Regex("[^A-Z\\\\s]"), " ")
            .replace(Regex("\\\\s+"), " ")
            .trim()

    fun parsePieceScores(rawText: String): Map<String, Float> {
        val map = LinkedHashMap<String, Float>()
        rawText.lineSequence().forEach { line ->
            val trimmed = line.trimEnd('\\r', '\\n')
            if (trimmed.isBlank()) return@forEach
            val tabIdx = trimmed.indexOf('\\t')
            if (tabIdx <= 0) return@forEach
            val piece = trimmed.substring(0, tabIdx)
            val score = trimmed.substring(tabIdx + 1).toFloatOrNull() ?: return@forEach
            map[piece] = score
        }
        return map
    }

    fun encode(
        rawPhrase: String,
        pieceScores: Map<String, Float>,
        validTokens: Set<String> = pieceScores.keys
    ): WakeWordEncodeResult {
        val normalized = normalizePhrase(rawPhrase)
        val letterCount = normalized.count { it in 'A'..'Z' }
        val words = normalized.split(" ").filter { it.isNotBlank() }

        if (normalized.isEmpty()) {
            return WakeWordEncodeResult.Invalid("Enter a wake phrase using English letters.")
        }
        if (letterCount < MIN_LETTERS) {
            return WakeWordEncodeResult.Invalid("Use at least 4 letters so Alia doesn't trigger accidentally.")
        }
        if (words.size > MAX_WORDS) {
            return WakeWordEncodeResult.Invalid("Keep your wake phrase to 4 words or fewer.")
        }
        if (pieceScores.isEmpty()) {
            return WakeWordEncodeResult.Invalid("Offline wake vocabulary table is missing on this build.")
        }

        val tokens = mutableListOf<String>()
        for (word in words) {
            val encodedWord = encodePieceSequence("\$SPACE_SYMBOL\$word", pieceScores, validTokens)
                ?: return WakeWordEncodeResult.Invalid(
                    "Could not encode \\"\$word\\" with the offline wake model. Try simpler English spelling."
                )
            tokens.addAll(encodedWord)
        }

        val tag = "@" + words.joinToString("_")
        val scoreWeight = if (words.size == 1) "1.7" else "2.0"
        val warning = if (letterCount <= 4) {
            "Short wake phrase—use Balanced or Noisy Space sensitivity to reduce false triggers."
        } else null

        return WakeWordEncodeResult.Success(
            normalizedPhrase = normalized,
            tokens = tokens,
            keywordsLine = "\${tokens.joinToString(" ")} :\$scoreWeight \$tag",
            warning = warning
        )
    }

    private fun encodePieceSequence(
        text: String,
        pieceScores: Map<String, Float>,
        validTokens: Set<String>
    ): List<String>? {
        val n = text.length
        if (n == 0) return emptyList()

        val bestScore = FloatArray(n + 1) { Float.NEGATIVE_INFINITY }
        val prevIndex = IntArray(n + 1) { -1 }
        val chosenPiece = arrayOfNulls<String>(n + 1)
        bestScore[0] = 0f

        for (i in 0 until n) {
            if (bestScore[i].isInfinite() && bestScore[i] < 0f) continue
            val maxLen = minOf(16, n - i)
            for (len in 1..maxLen) {
                val sub = text.substring(i, i + len)
                val pieceScore = pieceScores[sub] ?: continue
                if (sub !in validTokens) continue
                val candidate = bestScore[i] + pieceScore
                if (candidate > bestScore[i + len]) {
                    bestScore[i + len] = candidate
                    prevIndex[i + len] = i
                    chosenPiece[i + len] = sub
                }
            }
        }

        if (prevIndex[n] == -1) return null

        val result = mutableListOf<String>()
        var cursor = n
        while (cursor > 0) {
            val piece = chosenPiece[cursor] ?: return null
            result.add(piece)
            cursor = prevIndex[cursor]
        }
        result.reverse()
        return result
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/WakeWordEngine.kt',
    name: 'WakeWordEngine.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Sherpa-ONNX wake spotter with single open AudioRecord, 1.5s pre-roll replay, preset/custom keyword loading with safe rollback, AGC + gain normalization, live telemetry, and mic error self-healing.',
    content: `package com.alia.assistant.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AutomaticGainControl
import android.util.Log
import androidx.core.content.ContextCompat
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineStream
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import com.k2fsa.sherpa.onnx.getFeatureConfig
import com.k2fsa.sherpa.onnx.getKeywordsFile
import com.k2fsa.sherpa.onnx.getKwsModelConfig
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.abs
import kotlin.math.sqrt

data class WakeTelemetry(
    val rmsLevel: Float = 0f,
    val peakLevel: Float = 0f,
    val agcActive: Boolean = false,
    val micHealthy: Boolean = true,
    val sherpaFramesProcessed: Long = 0L,
    val wakeDetectionCount: Int = 0,
    val lastWakeKeyword: String = "",
    val effectiveThreshold: Float = 0.15f
)

/**
 * Low-CPU, 100% offline wake-word + continuous mic pipeline backed by Sherpa-ONNX KWS.
 *
 * Key reliability improvements:
 * 1. Maintains a 1.5s PcmPreRollBuffer so immediate speech after "Alia" / "Hey Alia"
 *    during chime/Vosk init is replayed seamlessly without clipping the first word.
 * 2. Enables hardware AutomaticGainControl (when available) + gentle software normalization.
 * 3. Recovers cleanly with exponential backoff if AudioRecord stalls or another app/call takes the mic.
 * 4. Reads runtime Quiet / Balanced / Noisy / Custom threshold from AliaSettingsStore.
 */
class WakeWordEngine(
    private val context: Context,
    private val onWakeWordTriggered: (String) -> Unit,
    private val onStatusChanged: (String) -> Unit = {},
    private val onAudioLevel: (Float) -> Unit = {},
    private val onTelemetry: (WakeTelemetry) -> Unit = {},
    private val onMicRecoveryChanged: (Boolean) -> Unit = {}
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var keywordSpotter: KeywordSpotter? = null
    private var loadedThreshold: Float = -1f
    private var loadedWakeKey: String = ""
    private var listenJob: Job? = null
    private val isRunning = AtomicBoolean(false)
    private val commandPending = AtomicBoolean(false)
    private val sessionCounter = AtomicLong(0L)
    private val preRollBuffer = PcmPreRollBuffer(capacitySamples = 24_000)

    @Volatile
    private var activeSessionId = 0L

    @Volatile
    private var audioRecord: AudioRecord? = null

    @Volatile
    private var activeCommandSession: VoskCommandRecognizer.CommandSession? = null

    @Volatile
    private var commandGuardUntilMs: Long = 0L

    @Volatile
    private var commandSessionStartMs: Long = 0L

    @Volatile
    private var commandCompletion: CompletableDeferred<List<RecognitionCandidate>>? = null

    @Volatile
    private var wakeSampleCursor: Long = 0L

    @Volatile
    private var sherpaFramesCount: Long = 0L

    @Volatile
    private var wakeHitCount: Int = 0

    @Volatile
    private var lastKeywordLabel: String = ""

    fun isLoopActive(): Boolean = isRunning.get() && listenJob?.isActive == true

    fun markCommandPending() {
        commandPending.set(true)
    }

    fun clearCommandPending() {
        activeCommandSession = null
        commandCompletion?.let { if (!it.isCompleted) it.complete(emptyList()) }
        commandCompletion = null
        commandPending.set(false)
    }

    fun resetTelemetryCounters() {
        wakeHitCount = 0
        lastKeywordLabel = ""
        onTelemetry(
            WakeTelemetry(
                effectiveThreshold = AliaSettingsStore.getEffectiveThreshold(context),
                sherpaFramesProcessed = sherpaFramesCount,
                wakeDetectionCount = 0,
                lastWakeKeyword = ""
            )
        )
    }

    fun reloadSensitivity() {
        val wasRunning = isLoopActive()
        val desired = AliaSettingsStore.getEffectiveThreshold(context)
        if (kotlin.math.abs(desired - loadedThreshold) < 0.001f && wasRunning) return
        stop()
        runCatching { keywordSpotter?.release() }
        keywordSpotter = null
        loadedThreshold = -1f
        if (wasRunning || ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            start()
        }
    }

    fun start() {
        if (!isRunning.compareAndSet(false, true)) return
        if (listenJob?.isActive == true) return

        val hasMic = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) {
            isRunning.set(false)
            onStatusChanged("Wake error: Microphone permission missing")
            onTelemetry(WakeTelemetry(micHealthy = false, effectiveThreshold = AliaSettingsStore.getEffectiveThreshold(context)))
            return
        }

        val mySession = sessionCounter.incrementAndGet()
        activeSessionId = mySession
        onStatusChanged("Loading offline wake model...")

        listenJob = scope.launch {
            var retryDelayMs = 600L
            while (isActive && isRunning.get()) {
                var recorder: AudioRecord? = null
                var agc: AutomaticGainControl? = null
                var stream: OnlineStream? = null

                try {
                    val threshold = AliaSettingsStore.getEffectiveThreshold(context)
                    val spotter = ensureSpotterInitialized(threshold) ?: return@launch

                    val sampleRate = 16000
                    val chunkSamples = (sampleRate * 0.05).toInt() // 50ms low-latency frames
                    val minBuf = AudioRecord.getMinBufferSize(
                        sampleRate,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT
                    )
                    if (minBuf <= 0) {
                        Log.w(TAG, "AudioRecord buffer unavailable on this device.")
                        onMicRecoveryChanged(true)
                        onStatusChanged("Mic recovering (buffer unavailable)...")
                        delay(retryDelayMs)
                        retryDelayMs = (retryDelayMs * 2).coerceAtMost(4000L)
                        continue
                    }

                    val bufferBytes = maxOf(minBuf * 2, chunkSamples * 2 * 6)
                    val rec = openAudioRecord(sampleRate, bufferBytes)
                    if (rec == null) {
                        onMicRecoveryChanged(true)
                        onStatusChanged("Mic busy or paused by another app — retrying...")
                        onTelemetry(
                            WakeTelemetry(
                                micHealthy = false,
                                effectiveThreshold = threshold,
                                sherpaFramesProcessed = sherpaFramesCount,
                                wakeDetectionCount = wakeHitCount,
                                lastWakeKeyword = lastKeywordLabel
                            )
                        )
                        delay(retryDelayMs)
                        retryDelayMs = (retryDelayMs * 2).coerceAtMost(4000L)
                        continue
                    }

                    recorder = rec
                    audioRecord = rec
                    val agcEnabled = attachAgcIfAvailable(rec).also { (enabled, effect) ->
                        agc = effect
                        if (enabled) Log.i(TAG, "Hardware AutomaticGainControl enabled")
                    }.first

                    rec.startRecording()
                    retryDelayMs = 600L
                    onMicRecoveryChanged(false)
                    preRollBuffer.clear()

                    val activeStream = spotter.createStream()
                    stream = activeStream
                    val rawBuffer = ShortArray(chunkSamples)
                    val boostedBuffer = ShortArray(chunkSamples)
                    var frameCounter = 0
                    var consecutiveZeroReads = 0

                    onStatusChanged(
                        "Wake mic active · Threshold \${String.format(java.util.Locale.US, "%.2f", threshold)}"
                    )

                    while (isActive && isRunning.get()) {
                        val read = rec.read(rawBuffer, 0, rawBuffer.size)
                        if (read < 0) {
                            Log.w(TAG, "AudioRecord read error code=\$read — restarting mic")
                            break
                        }
                        if (read == 0) {
                            consecutiveZeroReads++
                            if (consecutiveZeroReads >= 25) {
                                Log.w(TAG, "AudioRecord returned 25 consecutive zero frames — recovering")
                                break
                            }
                            delay(20L)
                            continue
                        }
                        consecutiveZeroReads = 0

                        var sumSq = 0.0
                        var maxAbs = 0
                        for (idx in 0 until read) {
                            val s = rawBuffer[idx].toInt()
                            val absVal = abs(s)
                            if (absVal > maxAbs) maxAbs = absVal
                            sumSq += s.toDouble() * s.toDouble()
                        }

                        // Gentle software normalization on quiet microphones (capped at 2.8x to prevent noise floor blow-up)
                        val softwareGain = if (!agcEnabled && maxAbs in 180..3200) {
                            (6500f / maxAbs.toFloat()).coerceIn(1.0f, 2.8f)
                        } else {
                            1.0f
                        }

                        val floatSamples = FloatArray(read) { idx ->
                            val scaled = (rawBuffer[idx] * softwareGain)
                                .toInt()
                                .coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())
                            boostedBuffer[idx] = scaled.toShort()
                            scaled / 32768.0f
                        }

                        // Append boosted PCM into circular 1.5s pre-roll RAM buffer
                        preRollBuffer.append(boostedBuffer, read)

                        val rms = sqrt(sumSq / read) / 32768.0
                        val normLevel = (rms * 14.0).toFloat().coerceIn(0f, 1f)
                        val peakNorm = (maxAbs / 32768.0f).coerceIn(0f, 1f)

                        frameCounter++
                        if (frameCounter % 2 == 0) {
                            onAudioLevel(normLevel)
                            onTelemetry(
                                WakeTelemetry(
                                    rmsLevel = normLevel,
                                    peakLevel = peakNorm,
                                    agcActive = agcEnabled,
                                    micHealthy = true,
                                    sherpaFramesProcessed = sherpaFramesCount,
                                    wakeDetectionCount = wakeHitCount,
                                    lastWakeKeyword = lastKeywordLabel,
                                    effectiveThreshold = threshold
                                )
                            )
                        }

                        val cmdSession = activeCommandSession
                        if (cmdSession != null) {
                            val now = System.currentTimeMillis()
                            if (now >= commandGuardUntilMs) {
                                cmdSession.acceptAudio(boostedBuffer, read)
                            }
                            if (cmdSession.shouldFinish(now, commandSessionStartMs)) {
                                val candidates = runCatching { cmdSession.finishAndGetCandidates() }
                                    .getOrDefault(emptyList())
                                val deferred = commandCompletion
                                activeCommandSession = null
                                commandCompletion = null
                                commandPending.set(false)
                                spotter.reset(activeStream)
                                deferred?.complete(candidates)
                            }
                        } else if (!commandPending.get()) {
                            sherpaFramesCount++
                            activeStream.acceptWaveform(floatSamples, sampleRate)
                            while (spotter.isReady(activeStream)) {
                                spotter.decode(activeStream)
                                val detected = spotter.getResult(activeStream).keyword.trim()
                                if (detected.isNotBlank()) {
                                    spotter.reset(activeStream)
                                    wakeSampleCursor = preRollBuffer.currentCursor()
                                    wakeHitCount++
                                    lastKeywordLabel = detected
                                    commandPending.set(true)
                                    onAudioLevel(0f)
                                    onTelemetry(
                                        WakeTelemetry(
                                            rmsLevel = normLevel,
                                            peakLevel = peakNorm,
                                            agcActive = agcEnabled,
                                            micHealthy = true,
                                            sherpaFramesProcessed = sherpaFramesCount,
                                            wakeDetectionCount = wakeHitCount,
                                            lastWakeKeyword = detected,
                                            effectiveThreshold = threshold
                                        )
                                    )
                                    onWakeWordTriggered(detected)
                                    break
                                }
                            }
                        }
                    }

                    // If loop exited while still supposed to run, signal recovery before next retry
                    if (isActive && isRunning.get()) {
                        onMicRecoveryChanged(true)
                        onStatusChanged("Mic recovering after interruption...")
                        delay(retryDelayMs)
                        retryDelayMs = (retryDelayMs * 2).coerceAtMost(4000L)
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w(TAG, "Wake-word mic cycle exception: \${e.message}")
                    if (isActive && isRunning.get()) {
                        onMicRecoveryChanged(true)
                        onStatusChanged("Mic recovering: \${e.message ?: "retrying"}")
                        delay(retryDelayMs)
                        retryDelayMs = (retryDelayMs * 2).coerceAtMost(4000L)
                    }
                } finally {
                    val dangling = activeCommandSession
                    if (dangling != null) {
                        val fallback = runCatching { dangling.finishAndGetCandidates() }.getOrDefault(emptyList())
                        commandCompletion?.let { if (!it.isCompleted) it.complete(fallback) }
                    } else {
                        commandCompletion?.let { if (!it.isCompleted) it.complete(emptyList()) }
                    }
                    activeCommandSession = null
                    commandCompletion = null
                    commandPending.set(false)
                    runCatching { stream?.release() }
                    runCatching { agc?.release() }
                    runCatching { recorder?.stop() }
                    runCatching { recorder?.release() }
                    if (audioRecord === recorder) audioRecord = null
                }
            }

            onAudioLevel(0f)
            onMicRecoveryChanged(false)
            if (activeSessionId == mySession) {
                isRunning.set(false)
            }
        }
    }

    /**
     * Captures the user's command on the ALREADY-OPEN AudioRecord when the wake loop is active,
     * replaying any post-wake PCM frames captured in PcmPreRollBuffer during chime/session setup.
     */
    suspend fun captureCommandWithOpenMic(
        session: VoskCommandRecognizer.CommandSession,
        chimeGuardMs: Long = 0L,
        replayPreRoll: Boolean = true
    ): List<RecognitionCandidate> {
        if (isLoopActive()) {
            if (replayPreRoll && wakeSampleCursor > 0L) {
                val postWakePcm = preRollBuffer.extractSince(wakeSampleCursor)
                if (postWakePcm.isNotEmpty()) {
                    var offset = 0
                    val step = 800 // 50ms slices
                    while (offset < postWakePcm.size) {
                        val len = minOf(step, postWakePcm.size - offset)
                        val slice = postWakePcm.copyOfRange(offset, offset + len)
                        session.acceptAudio(slice, slice.size)
                        offset += len
                    }
                }
            }
            wakeSampleCursor = 0L

            val deferred = CompletableDeferred<List<RecognitionCandidate>>()
            val now = System.currentTimeMillis()
            commandSessionStartMs = now
            commandGuardUntilMs = now + chimeGuardMs
            commandCompletion = deferred
            activeCommandSession = session

            val captured = withTimeoutOrNull(11_500L) {
                deferred.await()
            }
            if (captured != null) return captured

            val fallback = runCatching { session.finishAndGetCandidates() }.getOrDefault(emptyList())
            activeCommandSession = null
            commandCompletion = null
            commandPending.set(false)
            return fallback
        }

        return captureStandalone(session, chimeGuardMs)
    }

    private suspend fun captureStandalone(
        session: VoskCommandRecognizer.CommandSession,
        chimeGuardMs: Long
    ): List<RecognitionCandidate> = withContext(Dispatchers.IO) {
        val sampleRate = 16000
        val chunkSamples = (sampleRate * 0.05).toInt()
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            commandPending.set(false)
            return@withContext emptyList()
        }

        val rec = openAudioRecord(sampleRate, maxOf(minBuf * 2, chunkSamples * 2 * 4)) ?: run {
            commandPending.set(false)
            return@withContext emptyList()
        }

        var agc: AutomaticGainControl? = null
        try {
            agc = attachAgcIfAvailable(rec).second
            rec.startRecording()
            val startMs = System.currentTimeMillis()
            val guardUntilMs = startMs + chimeGuardMs
            val shortBuffer = ShortArray(chunkSamples)
            while (isActive) {
                val read = rec.read(shortBuffer, 0, shortBuffer.size)
                if (read > 0) {
                    val now = System.currentTimeMillis()
                    if (now >= guardUntilMs) {
                        session.acceptAudio(shortBuffer, read)
                    }
                    if (session.shouldFinish(now, startMs)) {
                        return@withContext runCatching { session.finishAndGetCandidates() }
                            .getOrDefault(emptyList())
                    }
                }
            }
            runCatching { session.finishAndGetCandidates() }.getOrDefault(emptyList())
        } finally {
            commandPending.set(false)
            runCatching { agc?.release() }
            runCatching { rec.stop() }
            runCatching { rec.release() }
        }
    }

    private fun attachAgcIfAvailable(rec: AudioRecord): Pair<Boolean, AutomaticGainControl?> {
        return runCatching {
            if (!AutomaticGainControl.isAvailable()) return@runCatching false to null
            val effect = AutomaticGainControl.create(rec.audioSessionId)
            if (effect != null) {
                effect.enabled = true
                effect.enabled to effect
            } else {
                false to null
            }
        }.getOrDefault(false to null)
    }

    private fun openAudioRecord(sampleRate: Int, bufferBytes: Int): AudioRecord? {
        val sources = intArrayOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC
        )
        for (source in sources) {
            val candidate = try {
                AudioRecord(
                    source,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferBytes
                )
            } catch (e: SecurityException) {
                Log.w(TAG, "Mic permission missing: \${e.message}")
                return null
            } catch (e: Exception) {
                Log.w(TAG, "AudioRecord source \$source failed: \${e.message}")
                null
            }
            if (candidate != null) {
                if (candidate.state == AudioRecord.STATE_INITIALIZED) {
                    return candidate
                }
                runCatching { candidate.release() }
            }
        }
        return null
    }

    fun stop() {
        isRunning.set(false)
        clearCommandPending()
        onAudioLevel(0f)
        val jobToCancel = listenJob
        listenJob = null
        jobToCancel?.cancel()
        runCatching { audioRecord?.stop() }
        runCatching { audioRecord?.release() }
        audioRecord = null
    }

    fun release() {
        stop()
        runCatching { keywordSpotter?.release() }
        keywordSpotter = null
        scope.cancel()
    }

    private fun ensureSpotterInitialized(threshold: Float): KeywordSpotter? {
        val preset = AliaSettingsStore.getWakeWordPreset(context)
        val customPhrase = AliaSettingsStore.getCustomWakePhrase(context)
        val wakeKey = "\${preset.id}|\$customPhrase"
        if (keywordSpotter != null && kotlin.math.abs(loadedThreshold - threshold) < 0.001f && loadedWakeKey == wakeKey) {
            return keywordSpotter
        }
        runCatching { keywordSpotter?.release() }
        keywordSpotter = null

        val tryCustomOrPreset = preset != WakeWordPreset.HEY_ALIA_BOTH
        if (tryCustomOrPreset) {
            val loaded = runCatching {
                loadSpotterFromFilesDir(preset, customPhrase, threshold)
            }.getOrElse { err ->
                Log.w(TAG, "Custom/preset wake word failed (\${err.message}), rolling back to Hey Alia & Alia")
                onStatusChanged("Wake word rolled back to Hey Alia & Alia (\${err.message ?: "unsupported"})")
                null
            }
            if (loaded != null) {
                keywordSpotter = loaded
                loadedThreshold = threshold
                loadedWakeKey = wakeKey
                return loaded
            }
            // Safe rollback to default bundled wake word
            AliaSettingsStore.setWakeWordPreset(context, WakeWordPreset.HEY_ALIA_BOTH)
        }

        return runCatching {
            val assetDir = KWS_ASSET_DIR
            val modelConfig = buildAssetModelConfig(assetDir)
                ?: getKwsModelConfig(type = 1)
                ?: error("Sherpa KWS model config unavailable")
            val config = KeywordSpotterConfig(
                featConfig = getFeatureConfig(sampleRate = 16000, featureDim = 80),
                modelConfig = modelConfig,
                keywordsFile = "\$assetDir/keywords.txt",
                keywordsScore = 2.0f,
                keywordsThreshold = threshold
            )
            KeywordSpotter(assetManager = context.assets, config = config).also {
                keywordSpotter = it
                loadedThreshold = threshold
                loadedWakeKey = "\${WakeWordPreset.HEY_ALIA_BOTH.id}|"
            }
        }.getOrElse { error ->
            Log.w(
                TAG,
                "Sherpa-ONNX KWS assets not loaded (\${error.message}). Tap 'Test Alia' to test."
            )
            onStatusChanged("Wake error: \${error.message ?: "Offline model failed"}")
            null
        }
    }

    private fun buildAssetModelConfig(assetDir: String): OnlineModelConfig? {
        val entries = runCatching { context.assets.list(assetDir)?.toList().orEmpty() }.getOrDefault(emptyList())
        if (entries.isEmpty()) return null
        val encoder = entries.firstOrNull { it.startsWith("encoder") && it.endsWith(".int8.onnx") }
            ?: entries.firstOrNull { it.startsWith("encoder") && it.endsWith(".onnx") }
            ?: return null
        val decoder = entries.firstOrNull { it.startsWith("decoder") && it.endsWith(".int8.onnx") }
            ?: entries.firstOrNull { it.startsWith("decoder") && it.endsWith(".onnx") }
            ?: return null
        val joiner = entries.firstOrNull { it.startsWith("joiner") && it.endsWith(".int8.onnx") }
            ?: entries.firstOrNull { it.startsWith("joiner") && it.endsWith(".onnx") }
            ?: return null
        if ("tokens.txt" !in entries) return null
        return OnlineModelConfig(
            transducer = OnlineTransducerModelConfig(
                encoder = "\$assetDir/\$encoder",
                decoder = "\$assetDir/\$decoder",
                joiner = "\$assetDir/\$joiner"
            ),
            tokens = "\$assetDir/tokens.txt",
            modelType = "zipformer",
            numThreads = 2,
            debug = false,
            provider = "cpu"
        )
    }

    private fun loadSpotterFromFilesDir(
        preset: WakeWordPreset,
        customPhrase: String,
        threshold: Float
    ): KeywordSpotter {
        val targetDir = File(context.filesDir, "kws_model")
        val assetDir = KWS_ASSET_DIR
        val assetList = context.assets.list(assetDir)?.toList().orEmpty()
        require(assetList.isNotEmpty()) { "Offline wake model assets missing" }

        val encoderName = assetList.firstOrNull { it.startsWith("encoder") && it.endsWith(".int8.onnx") }
            ?: assetList.firstOrNull { it.startsWith("encoder") && it.endsWith(".onnx") }
            ?: error("Missing encoder model")
        val decoderName = assetList.firstOrNull { it.startsWith("decoder") && it.endsWith(".int8.onnx") }
            ?: assetList.firstOrNull { it.startsWith("decoder") && it.endsWith(".onnx") }
            ?: error("Missing decoder model")
        val joinerName = assetList.firstOrNull { it.startsWith("joiner") && it.endsWith(".int8.onnx") }
            ?: assetList.firstOrNull { it.startsWith("joiner") && it.endsWith(".onnx") }
            ?: error("Missing joiner model")

        val filesToCopy = buildList {
            add(encoderName)
            add(decoderName)
            add(joinerName)
            add("tokens.txt")
            if ("bpe_pieces.txt" in assetList) add("bpe_pieces.txt")
            preset.assetKeywordsFile?.let { if (it in assetList) add(it) }
        }
        targetDir.mkdirs()
        for (name in filesToCopy) {
            val dest = File(targetDir, name)
            if (!dest.exists() || dest.length() == 0L) {
                context.assets.open("\$assetDir/\$name").use { input ->
                    dest.outputStream().use { output -> input.copyTo(output) }
                }
            }
        }

        val keywordsPath = if (preset == WakeWordPreset.CUSTOM) {
            val piecesFile = File(targetDir, "bpe_pieces.txt")
            require(piecesFile.exists()) { "Custom wake vocabulary unavailable" }
            val pieces = CustomWakeWordEncoder.parsePieceScores(piecesFile.readText())
            val tokens = File(targetDir, "tokens.txt").readLines()
                .mapNotNull { it.trim().split(Regex("\\\\s+")).firstOrNull() }
                .filter { it.isNotEmpty() && it !in setOf("<blk>", "<sos/eos>", "<unk>") }
                .toSet()
            when (val encoded = CustomWakeWordEncoder.encode(customPhrase, pieces, tokens)) {
                is WakeWordEncodeResult.Success -> {
                    val out = File(targetDir, "keywords_active.txt")
                    out.writeText(encoded.keywordsLine + "\\n")
                    out.absolutePath
                }
                is WakeWordEncodeResult.Invalid -> error(encoded.reason)
            }
        } else {
            val assetKw = preset.assetKeywordsFile ?: "keywords.txt"
            File(targetDir, assetKw).absolutePath
        }

        val config = KeywordSpotterConfig(
            featConfig = getFeatureConfig(sampleRate = 16000, featureDim = 80),
            modelConfig = OnlineModelConfig(
                transducer = OnlineTransducerModelConfig(
                    encoder = File(targetDir, encoderName).absolutePath,
                    decoder = File(targetDir, decoderName).absolutePath,
                    joiner = File(targetDir, joinerName).absolutePath
                ),
                tokens = File(targetDir, "tokens.txt").absolutePath,
                modelType = "zipformer",
                numThreads = 2,
                debug = false,
                provider = "cpu"
            ),
            keywordsFile = keywordsPath,
            keywordsScore = 2.0f,
            keywordsThreshold = threshold
        )
        return KeywordSpotter(assetManager = null, config = config)
    }

    companion object {
        private const val TAG = "WakeWordEngine"
        const val KWS_ASSET_DIR = "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/VoskCommandRecognizer.kt',
    name: 'VoskCommandRecognizer.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Offline Vosk recognizer implementing CommandRecognitionEngine with JSON command/contact grammar, N-best scoring, [unk] filtering, and 1.1s/2.1s pause grace.',
    content: `package com.alia.assistant.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.ContactsContract
import android.util.Log
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.StorageService
import java.io.File
import java.util.Locale

/**
 * 100% OFFLINE command recognizer backed by Vosk.
 * Supports Grammar-Constrained decoding (command vocabulary + device contacts + saved aliases + [unk])
 * as well as Open-Vocabulary fallback, N-best candidate extraction, and unfinished-utterance patience.
 */
class VoskCommandRecognizer(private val context: Context) : CommandRecognitionEngine {

    override val engineId: String = "vosk_offline"
    override val displayName: String = "Vosk Offline"

    private var voskModel: Model? = null
    private val modelMutex = Mutex()

    override fun isAvailable(context: Context): Boolean {
        if (voskModel != null) return true
        val unpackedModel = File(context.filesDir, "model/am/final.mdl")
        val assetCheck = runCatching { context.assets.list("model-en-us")?.isNotEmpty() == true }
            .getOrDefault(false)
        return unpackedModel.exists() || assetCheck
    }

    suspend fun preloadModel() {
        withContext(Dispatchers.IO) {
            ensureModelLoaded()
        }
    }

    suspend fun createSession(
        useGrammar: Boolean = true,
        onPartialText: (String) -> Unit = {}
    ): CommandSession? = withContext(Dispatchers.IO) {
        val model = ensureModelLoaded() ?: run {
            Log.i(TAG, "No offline Vosk model bundled at assets/model-en-us; returning null.")
            return@withContext null
        }

        val recognizer = if (useGrammar) {
            val grammarJson = buildGrammarJson(context)
            runCatching {
                Recognizer(model, 16000.0f, grammarJson).apply {
                    runCatching { setMaxAlternatives(5) }
                }
            }.getOrElse { grammarErr ->
                Log.w(TAG, "Grammar Recognizer init failed (\${grammarErr.message}); using open vocab.")
                runCatching {
                    Recognizer(model, 16000.0f).apply {
                        runCatching { setMaxAlternatives(5) }
                    }
                }.getOrNull()
            }
        } else {
            runCatching {
                Recognizer(model, 16000.0f).apply {
                    runCatching { setMaxAlternatives(5) }
                }
            }.getOrNull()
        } ?: return@withContext null

        CommandSession(recognizer, onPartialText)
    }

    suspend fun decodePcmOpenVocab(pcm: ShortArray): List<RecognitionCandidate> = withContext(Dispatchers.IO) {
        if (pcm.isEmpty()) return@withContext emptyList()
        val model = ensureModelLoaded() ?: return@withContext emptyList()
        val recognizer = runCatching {
            Recognizer(model, 16000.0f).apply {
                runCatching { setMaxAlternatives(5) }
            }
        }.getOrNull() ?: return@withContext emptyList()

        val retrySession = CommandSession(recognizer) {}
        try {
            var offset = 0
            val sliceSize = 800
            while (offset < pcm.size) {
                val len = minOf(sliceSize, pcm.size - offset)
                val slice = pcm.copyOfRange(offset, offset + len)
                retrySession.acceptAudio(slice, slice.size, recordPcm = false)
                offset += len
            }
            runCatching { retrySession.finishAndGetCandidates() }.getOrDefault(emptyList())
        } finally {
            retrySession.close()
        }
    }

    inner class CommandSession(
        private val recognizer: Recognizer,
        private val onPartialText: (String) -> Unit
    ) {
        private val segmentAltSets = mutableListOf<List<RecognitionCandidate>>()
        private val capturedChunks = mutableListOf<ShortArray>()
        private var capturedSamplesTotal = 0
        private var lastPartial: String = ""
        private var lastCombinedText: String = ""
        private var lastSpeechActivityMs: Long = 0L

        @Volatile
        private var closed = false

        fun getCapturedPcm(): ShortArray {
            if (capturedSamplesTotal <= 0) return ShortArray(0)
            val out = ShortArray(capturedSamplesTotal)
            var pos = 0
            for (chunk in capturedChunks) {
                System.arraycopy(chunk, 0, out, pos, chunk.size)
                pos += chunk.size
            }
            return out
        }

        fun acceptAudio(samples: ShortArray, len: Int, recordPcm: Boolean = true) {
            if (closed || len <= 0) return
            if (recordPcm && capturedSamplesTotal < MAX_CAPTURED_SAMPLES) {
                val copyLen = minOf(len, MAX_CAPTURED_SAMPLES - capturedSamplesTotal)
                capturedChunks.add(samples.copyOf(copyLen))
                capturedSamplesTotal += copyLen
            }
            val isSegmentEnd = recognizer.acceptWaveForm(samples, len)
            val now = System.currentTimeMillis()
            if (isSegmentEnd) {
                val alts = parseCandidates(recognizer.result)
                if (alts.isNotEmpty()) {
                    segmentAltSets.add(alts)
                    lastSpeechActivityMs = now
                    val combined = segmentAltSets.joinToString(" ") { it.first().text }.trim()
                    lastCombinedText = combined
                    onPartialText(combined)
                }
                lastPartial = ""
            } else {
                val partial = cleanTokens(parsePartial(recognizer.partialResult))
                if (partial.isNotBlank()) {
                    lastSpeechActivityMs = now
                    val prefix = segmentAltSets.joinToString(" ") { it.first().text }.trim()
                    val combined = if (prefix.isNotBlank()) "\$prefix \$partial" else partial
                    if (combined != lastPartial) {
                        lastPartial = combined
                        lastCombinedText = combined
                        onPartialText(combined)
                    }
                }
            }
        }

        fun shouldFinish(nowMs: Long, sessionStartMs: Long): Boolean {
            if (nowMs - sessionStartMs >= MAX_SILENT_SAFETY_MS) return true
            val hasSpeech = segmentAltSets.isNotEmpty() || lastPartial.isNotBlank()
            if (!hasSpeech || lastSpeechActivityMs <= 0L) return false

            val requiredGrace = if (looksIncomplete(lastCombinedText)) {
                UNFINISHED_GRACE_MS
            } else {
                SILENCE_GRACE_MS
            }
            return (nowMs - lastSpeechActivityMs) >= requiredGrace
        }

        fun finishAndGetCandidates(): List<RecognitionCandidate> {
            if (closed) return emptyList()
            val finalAlts = runCatching { parseCandidates(recognizer.finalResult) }
                .getOrDefault(emptyList())
            if (finalAlts.isNotEmpty()) {
                segmentAltSets.add(finalAlts)
            }

            val merged = linkedMapOf<String, Float?>()
            fun putCandidate(text: String, conf: Float?) {
                val cleaned = cleanTokens(text)
                if (cleaned.isBlank()) return
                val existing = merged[cleaned]
                if (existing == null && cleaned !in merged) {
                    merged[cleaned] = conf
                } else if (conf != null && (existing == null || conf > existing)) {
                    merged[cleaned] = conf
                }
            }

            if (segmentAltSets.isNotEmpty()) {
                val topJoined = segmentAltSets.joinToString(" ") { it.first().text }
                val avgConf = segmentAltSets.mapNotNull { it.first().confidence }
                    .takeIf { it.isNotEmpty() }
                    ?.average()
                    ?.toFloat()
                putCandidate(topJoined, avgConf)

                if (segmentAltSets.size == 1) {
                    for (alt in segmentAltSets[0]) {
                        putCandidate(alt.text, alt.confidence)
                    }
                } else {
                    val prefixTop = segmentAltSets.dropLast(1).joinToString(" ") { it.first().text }
                    for (lastAlt in segmentAltSets.last()) {
                        putCandidate("\$prefixTop \${lastAlt.text}", lastAlt.confidence)
                    }
                    val suffixTop = segmentAltSets.drop(1).joinToString(" ") { it.first().text }
                    for (firstAlt in segmentAltSets.first()) {
                        putCandidate("\${firstAlt.text} \$suffixTop", firstAlt.confidence)
                    }
                }
            }

            if (lastPartial.isNotBlank()) {
                putCandidate(lastPartial, null)
            }

            close()
            return merged.entries
                .map { RecognitionCandidate(it.key, it.value) }
                .filter { cand ->
                    // When normalized probability 0..1 is returned and very low, keep only if nothing better exists
                    cand.confidence == null || cand.confidence > 1.0f || cand.confidence >= MIN_CONFIDENCE_THRESHOLD || merged.size == 1
                }
                .take(10)
        }

        fun close() {
            if (!closed) {
                closed = true
                runCatching { recognizer.close() }
            }
        }
    }

    private suspend fun ensureModelLoaded(): Model? = modelMutex.withLock {
        if (voskModel != null) return voskModel
        val deferred = CompletableDeferred<Model?>()
        StorageService.unpack(
            context,
            "model-en-us",
            "model",
            { model ->
                voskModel = model
                deferred.complete(model)
            },
            { exception ->
                Log.w(TAG, "Vosk unpack skipped: \${exception.message}")
                deferred.complete(null)
            }
        )
        deferred.await()
    }

    private fun parseCandidates(json: String?): List<RecognitionCandidate> {
        if (json.isNullOrBlank()) return emptyList()
        return runCatching {
            val obj = JSONObject(json)
            val out = linkedMapOf<String, Float?>()
            val arr = obj.optJSONArray("alternatives")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val cleaned = cleanTokens(item.optString("text"))
                    if (cleaned.isNotEmpty()) {
                        val conf = if (item.has("confidence")) {
                            item.optDouble("confidence").toFloat()
                        } else if (item.has("conf")) {
                            item.optDouble("conf").toFloat()
                        } else {
                            null
                        }
                        if (cleaned !in out) out[cleaned] = conf
                    }
                }
            }
            val single = cleanTokens(obj.optString("text"))
            if (single.isNotEmpty() && single !in out) {
                val conf = if (obj.has("confidence")) obj.optDouble("confidence").toFloat() else null
                out[single] = conf
            }
            out.entries.map { RecognitionCandidate(it.key, it.value) }
        }.getOrDefault(emptyList())
    }

    private fun parsePartial(json: String?): String {
        if (json.isNullOrBlank()) return ""
        return runCatching {
            JSONObject(json).optString("partial").trim()
        }.getOrDefault("")
    }

    private fun cleanTokens(text: String): String =
        text.replace("[unk]", " ", ignoreCase = true)
            .replace(Regex("\\\\s+"), " ")
            .trim()

    private fun looksIncomplete(text: String): Boolean {
        val lower = text.trim().lowercase(Locale.US)
        if (lower.isBlank()) return false
        return TRAILING_INCOMPLETE_ENDINGS.any { lower == it || lower.endsWith(" \$it") }
    }

    private fun buildGrammarJson(context: Context): String {
        val phrases = linkedSetOf<String>()

        // Core natural everyday phrases + vocabulary
        val baseGrammarWords = listOf(
            "alia", "hey alia", "hi alia", "ok alia",
            "lights on", "lights off", "light on", "light off",
            "turn on", "turn off", "switch on", "switch off", "put on", "put off",
            "flashlight", "torch", "lamp", "i need some light", "it is dark",
            "could you", "can you", "would you", "please", "for me", "right now", "my", "the", "it",
            "what time is it", "current time", "tell me the time", "time",
            "what day is today", "what date is it", "today", "date",
            "battery", "battery level", "how much battery do i have left", "charging",
            "volume up", "volume down", "louder", "quieter", "mute", "unmute", "silent",
            "set timer", "set timer for", "timer", "countdown", "remind me in", "half a minute",
            "set alarm", "set alarm for", "wake me up at", "alarm",
            "call", "dial", "phone", "ring",
            "when i say", "whenever i say", "i mean",
            "yes", "no", "cancel", "stop", "first one", "second one", "third one",
            "mobile", "work", "home", "other",
            "open", "launch", "start", "take a photo", "selfie",
            "close", "close app", "close this app", "exit", "exit app", "minimize", "go home", "home screen",
            "whatsapp", "what's up", "what app", "whats app", "what stop", "watts app",
            "youtube", "you tube", "telegram", "tele gram", "tiktok", "tick tock", "tik tok",
            "facebook", "face book", "instagram", "insta gram", "chats",
            "chrome", "camera", "messages", "sms",
            "calculator", "gallery", "photos", "music", "clock", "settings", "wifi", "bluetooth", "dialer",
            "data", "mobile data", "data connection", "cellular", "internet", "network", "control panel", "internet panel",
            "play", "song", "songs", "track", "pause", "pause music", "resume", "resume music", "stop music",
            "next song", "previous song", "skip", "spotify", "youtube music", "vlc",
            "brightness", "brightness up", "brightness down", "increase brightness", "lower brightness",
            "dim", "dim screen", "brighter", "darker", "screen", "maximum", "minimum", "percent",
            "what is", "plus", "minus", "times", "multiplied by", "divided by", "over",
            "hi", "hello", "good morning", "good afternoon", "good evening", "how are you", "thank you", "help",
            "hour", "hours", "minute", "minutes", "second", "seconds", "am", "pm", "o'clock",
            "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
            "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
            "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty", "fifty",
            "sixty", "seventy", "eighty", "ninety", "hundred"
        )
        phrases.addAll(baseGrammarWords)

        // Inject locally saved contact nickname aliases
        for (alias in AliaSettingsStore.getAliases(context)) {
            alias.spokenAlias.lowercase(Locale.US).split(Regex("\\\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
            alias.targetContactName.lowercase(Locale.US).split(Regex("\\\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
        }

        // Inject locally saved app nickname aliases
        for (appAlias in AliaSettingsStore.getAppAliases(context)) {
            appAlias.spokenAlias.lowercase(Locale.US).split(Regex("\\\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
            appAlias.targetAppName.lowercase(Locale.US).split(Regex("\\\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
        }

        // Inject cached launchable installed app name tokens discovered via <queries>
        for (token in com.alia.assistant.intent.InstalledAppResolver.getCachedGrammarTokens(context, maxTokens = 160)) {
            phrases.add(token)
        }

        // Inject cached local music title/artist words when audio permission is granted
        for (token in com.alia.assistant.intent.LocalMusicResolver.getCachedGrammarTokens(context, maxTokens = 120)) {
            phrases.add(token)
        }

        // Inject local device contact tokens ONLY when READ_CONTACTS is already granted (zero network)
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            runCatching {
                context.contentResolver.query(
                    ContactsContract.Contacts.CONTENT_URI,
                    arrayOf(ContactsContract.Contacts.DISPLAY_NAME_PRIMARY),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    var addedTokens = 0
                    while (cursor.moveToNext() && addedTokens < 140) {
                        val name = cursor.getString(0)?.lowercase(Locale.US) ?: continue
                        val parts = name.split(Regex("\\\\s+"))
                        for (part in parts) {
                            val clean = part.replace(Regex("[^a-z']"), "")
                            if (clean.length >= 2 && phrases.add(clean)) {
                                addedTokens++
                            }
                        }
                    }
                }
            }
        }

        phrases.add("[unk]")
        val arr = JSONArray()
        phrases.forEach { arr.put(it) }
        return arr.toString()
    }

    fun release() {
        runCatching { voskModel?.close() }
        voskModel = null
    }

    companion object {
        private const val TAG = "VoskCommandRecognizer"
        private const val SILENCE_GRACE_MS = 1100L
        private const val UNFINISHED_GRACE_MS = 2100L
        private const val MAX_SILENT_SAFETY_MS = 10_000L
        private const val MAX_CAPTURED_SAMPLES = 160_000
        private const val MIN_CONFIDENCE_THRESHOLD = 0.20f

        private val TRAILING_INCOMPLETE_ENDINGS = listOf(
            "call", "dial", "phone", "ring", "open", "launch", "start", "close",
            "set timer", "timer for", "set alarm", "alarm for", "wake me up at",
            "for", "at", "to", "i mean", "plus", "minus", "times", "divided by"
        )
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/AndroidOnDeviceSpeechEngine.kt',
    name: 'AndroidOnDeviceSpeechEngine.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Strictly on-device Android SpeechRecognizer engine (API 31+) gated by isOnDeviceRecognitionAvailable with zero cloud fallback.',
    content: `package com.alia.assistant.voice

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * Strictly on-device Android SpeechRecognizer integration (Android 12 / API 31+).
 * Never falls back to SpeechRecognizer.createSpeechRecognizer() so voice audio never
 * goes to remote servers when offline-only mode is enforced.
 */
class AndroidOnDeviceSpeechEngine : CommandRecognitionEngine {

    override val engineId: String = "android_on_device"
    override val displayName: String = "Android On-Device SpeechRecognizer"

    override fun isAvailable(context: Context): Boolean {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(context) }.getOrDefault(false)
    }

    suspend fun recognizeOnce(
        context: Context,
        onPartial: (String) -> Unit = {},
        timeoutMs: Long = 9_500L
    ): RecognitionOutcome {
        if (!isAvailable(context)) {
            return RecognitionOutcome(
                engineName = displayName,
                candidates = emptyList(),
                errorNote = "Android on-device speech recognizer unavailable on this device/API level."
            )
        }

        return withContext(Dispatchers.Main.immediate) {
            val result = withTimeoutOrNull(timeoutMs) {
                suspendCancellableCoroutine<RecognitionOutcome> { cont ->
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                        if (cont.isActive) {
                            cont.resume(RecognitionOutcome(displayName, emptyList(), "Requires Android 12+"))
                        }
                        return@suspendCancellableCoroutine
                    }

                    val recognizer = runCatching {
                        SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                    }.getOrNull()

                    if (recognizer == null) {
                        if (cont.isActive) {
                            cont.resume(
                                RecognitionOutcome(displayName, emptyList(), "Failed to create on-device recognizer.")
                            )
                        }
                        return@suspendCancellableCoroutine
                    }

                    fun finish(outcome: RecognitionOutcome) {
                        runCatching { recognizer.destroy() }
                        if (cont.isActive) cont.resume(outcome)
                    }

                    recognizer.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) = Unit
                        override fun onBeginningOfSpeech() = Unit
                        override fun onRmsChanged(rmsdB: Float) = Unit
                        override fun onBufferReceived(buffer: ByteArray?) = Unit
                        override fun onEndOfSpeech() = Unit
                        override fun onEvent(eventType: Int, params: Bundle?) = Unit

                        override fun onPartialResults(partialResults: Bundle?) {
                            val partial = partialResults
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                ?.firstOrNull()
                                ?.trim()
                                .orEmpty()
                            if (partial.isNotEmpty()) onPartial(partial)
                        }

                        override fun onError(error: Int) {
                            finish(
                                RecognitionOutcome(
                                    engineName = displayName,
                                    candidates = emptyList(),
                                    errorNote = "On-device error code \$error"
                                )
                            )
                        }

                        override fun onResults(results: Bundle?) {
                            val texts = results
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                ?: emptyList()
                            val scores = results
                                ?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
                            val candidates = texts.mapIndexedNotNull { idx, txt ->
                                val clean = txt.trim()
                                if (clean.isEmpty()) null
                                else RecognitionCandidate(
                                    text = clean,
                                    confidence = scores?.getOrNull(idx)?.takeIf { it >= 0f }
                                )
                            }
                            finish(RecognitionOutcome(displayName, candidates))
                        }
                    })

                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
                        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                    }

                    cont.invokeOnCancellation {
                        runCatching { recognizer.cancel() }
                        runCatching { recognizer.destroy() }
                    }

                    runCatching {
                        recognizer.startListening(intent)
                    }.onFailure { err ->
                        finish(
                            RecognitionOutcome(
                                engineName = displayName,
                                candidates = emptyList(),
                                errorNote = err.message ?: "Unable to start listening"
                            )
                        )
                    }
                }
            }

            result ?: RecognitionOutcome(displayName, emptyList(), "Listening timed out")
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/WakeFeedbackHelper.kt',
    name: 'WakeFeedbackHelper.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Plays a crisp 90ms single-tone wake chime via AudioTrack, triggers a subtle 35ms vibration, and speaks offline replies via Android TextToSpeech.',
    content: `package com.alia.assistant.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale
import kotlin.math.PI
import kotlin.math.sin

data class OfflineVoiceOption(
    val name: String,
    val label: String,
    val genderHint: TtsVoiceMode,
    val localeTag: String
)

class WakeFeedbackHelper(private val context: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tts: TextToSpeech? = null
    @Volatile
    private var ttsReady = false

    init {
        runCatching {
            tts = TextToSpeech(context) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    runCatching {
                        tts?.language = Locale.getDefault()
                        ttsReady = true
                        applySavedVoice()
                    }
                }
            }
        }
    }

    fun getOfflineVoiceOptions(): List<OfflineVoiceOption> {
        val engine = tts ?: return emptyList()
        if (!ttsReady) return emptyList()
        val voices = runCatching { engine.voices.orEmpty() }.getOrDefault(emptyList())
        val defaultLang = Locale.getDefault().language
        return voices
            .filter { !it.isNetworkConnectionRequired }
            .filter { it.locale.language == defaultLang || it.locale.language == "en" }
            .sortedWith(compareBy({ it.locale.toLanguageTag() }, { it.name }))
            .take(12)
            .map { voice ->
                val hint = classifyGenderHint(voice.name)
                val shortCode = voice.name.substringAfterLast("-").uppercase(Locale.US)
                val genderLabel = when (hint) {
                    TtsVoiceMode.FEMALE -> "Female"
                    TtsVoiceMode.MALE -> "Male"
                    TtsVoiceMode.DEFAULT -> "Local"
                }
                OfflineVoiceOption(
                    name = voice.name,
                    label = "\$genderLabel · \${voice.locale.toLanguageTag()} (\$shortCode)",
                    genderHint = hint,
                    localeTag = voice.locale.toLanguageTag()
                )
            }
    }

    fun hasOfflineVoiceForMode(mode: TtsVoiceMode): Boolean {
        if (mode == TtsVoiceMode.DEFAULT) return true
        return getOfflineVoiceOptions().any { it.genderHint == mode }
    }

    fun applySavedVoice() {
        val engine = tts ?: return
        if (!ttsReady) return
        val mode = AliaSettingsStore.getTtsVoiceMode(context)
        val savedName = AliaSettingsStore.getTtsVoiceName(context)
        val offlineVoices = runCatching {
            engine.voices.orEmpty().filter { !it.isNetworkConnectionRequired }
        }.getOrDefault(emptyList())

        val selected = when {
            savedName.isNotEmpty() -> offlineVoices.firstOrNull { it.name == savedName }
            mode == TtsVoiceMode.DEFAULT -> null
            else -> offlineVoices.firstOrNull {
                (it.locale.language == Locale.getDefault().language || it.locale.language == "en") &&
                    classifyGenderHint(it.name) == mode
            }
        }

        runCatching {
            if (selected != null) {
                engine.voice = selected
                engine.setPitch(1.0f)
            } else {
                engine.language = Locale.getDefault()
                when (mode) {
                    TtsVoiceMode.MALE -> engine.setPitch(0.84f)
                    TtsVoiceMode.FEMALE -> engine.setPitch(1.06f)
                    TtsVoiceMode.DEFAULT -> engine.setPitch(1.0f)
                }
            }
        }
    }

    private fun classifyGenderHint(voiceName: String): TtsVoiceMode {
        val lower = voiceName.lowercase(Locale.US)
        if (
            lower.contains("female") || lower.contains("woman") ||
            lower.contains("-f-") || lower.endsWith("-f") ||
            listOf("sfg", "iog", "tpf", "sfb", "fis").any { lower.contains("-\$it") || lower.contains("x-\$it") }
        ) {
            return TtsVoiceMode.FEMALE
        }
        if (
            lower.contains("male") || lower.contains("man") ||
            lower.contains("-m-") || lower.endsWith("-m") ||
            listOf("iol", "iom", "tpc", "gba", "rjs", "tpd").any { lower.contains("-\$it") || lower.contains("x-\$it") }
        ) {
            return TtsVoiceMode.MALE
        }
        return TtsVoiceMode.DEFAULT
    }

    fun playWakeChimeAndVibrate() {
        vibrateBriefly()
        scope.launch {
            playSoftAscendingChime()
        }
    }

    fun speakOffline(text: String) {
        if (!ttsReady || text.isBlank()) return
        applySavedVoice()
        runCatching {
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "alia_reply")
        }
    }

    fun testCurrentVoice() {
        val label = AliaSettingsStore.getActiveWakeDisplayLabel(context)
        speakOffline("Hi, I am listening offline. Just say \$label whenever you need help.")
    }

    fun stopSpeaking() {
        runCatching { tts?.stop() }
    }

    private fun vibrateBriefly() {
        runCatching {
            val effect = VibrationEffect.createOneShot(35L, VibrationEffect.DEFAULT_AMPLITUDE)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val mgr = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                mgr.defaultVibrator.vibrate(effect)
            } else {
                val vibrator = context.getSystemService(Vibrator::class.java)
                vibrator?.vibrate(effect)
            }
        }
    }

    private suspend fun playSoftAscendingChime() {
        runCatching {
            val sampleRate = 22050
            val totalSamples = (sampleRate * 0.09).toInt() // Crisp 90ms chime so it never overlaps speech
            val buffer = ShortArray(totalSamples)

            val freq = 880.0
            for (i in 0 until totalSamples) {
                val env = sin(PI * i / totalSamples)
                val wave = sin(2.0 * PI * freq * i / sampleRate)
                buffer[i] = (wave * env * 0.22 * Short.MAX_VALUE).toInt().toShort()
            }

            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(buffer.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()

            track.write(buffer, 0, buffer.size)
            track.play()
            delay(110L)
            track.stop()
            track.release()
        }
    }

    fun release() {
        scope.cancel()
        runCatching {
            tts?.stop()
            tts?.shutdown()
        }
        tts = null
        ttsReady = false
    }
}
`,
  },
];
