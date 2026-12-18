package com.alia.assistant.voice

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
