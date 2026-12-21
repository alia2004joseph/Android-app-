package com.alia.assistant.voice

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
                val tail = file.readLines().takeLast(80).joinToString("\n")
                file.writeText(tail + "\n")
            }
            val stamp = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
            file.appendText("[$stamp] $line\n")
        }
    }

    fun readDebugLog(context: Context): String = runCatching {
        val file = File(context.filesDir, DEBUG_LOG_FILE)
        if (!file.exists()) "" else file.readLines().takeLast(40).joinToString("\n")
    }.getOrDefault("")

    fun clearDebugLog(context: Context) {
        runCatching {
            val file = File(context.filesDir, DEBUG_LOG_FILE)
            if (file.exists()) file.delete()
        }
    }
}
