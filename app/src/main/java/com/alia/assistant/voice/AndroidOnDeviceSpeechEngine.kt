package com.alia.assistant.voice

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
                                    errorNote = "On-device error code $error"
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
