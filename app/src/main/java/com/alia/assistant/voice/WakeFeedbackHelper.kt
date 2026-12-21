package com.alia.assistant.voice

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
                    label = "$genderLabel · ${voice.locale.toLanguageTag()} ($shortCode)",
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
            listOf("sfg", "iog", "tpf", "sfb", "fis").any { lower.contains("-$it") || lower.contains("x-$it") }
        ) {
            return TtsVoiceMode.FEMALE
        }
        if (
            lower.contains("male") || lower.contains("man") ||
            lower.contains("-m-") || lower.endsWith("-m") ||
            listOf("iol", "iom", "tpc", "gba", "rjs", "tpd").any { lower.contains("-$it") || lower.contains("x-$it") }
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
        speakOffline("Hi, I am listening offline. Just say $label whenever you need help.")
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
