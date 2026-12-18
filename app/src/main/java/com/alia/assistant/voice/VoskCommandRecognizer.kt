package com.alia.assistant.voice

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener
import org.vosk.android.SpeechService
import org.vosk.android.StorageService
import java.io.IOException

/**
 * 100% OFFLINE 10-second max command window recognizer using Vosk.
 * Completes immediately as soon as the user finishes speaking a command,
 * or sleeps automatically after 10 seconds to save battery.
 */
class VoskCommandRecognizer(private val context: Context) {

    private var voskModel: Model? = null
    private var speechService: SpeechService? = null

    suspend fun listenOnceFor10Seconds(
        onPartialText: (String) -> Unit = {}
    ): String? = withContext(Dispatchers.IO) {
        val model = ensureModelLoaded() ?: run {
            Log.i(TAG, "No offline Vosk model bundled at assets/model-en-us; returning null.")
            return@withContext null
        }

        val resultDeferred = CompletableDeferred<String?>()

        try {
            val recognizer = Recognizer(model, 16000.0f)
            speechService = SpeechService(recognizer, 16000.0f)

            speechService?.startListening(object : RecognitionListener {
                override fun onPartialResult(hypothesis: String?) {
                    val partial = parseVoskField(hypothesis, "partial")
                    if (!partial.isNullOrBlank()) {
                        onPartialText(partial)
                    }
                }

                override fun onResult(hypothesis: String?) {
                    val text = parseVoskField(hypothesis, "text")
                    if (!text.isNullOrBlank() && !resultDeferred.isCompleted) {
                        resultDeferred.complete(text)
                    }
                }

                override fun onFinalResult(hypothesis: String?) {
                    val text = parseVoskField(hypothesis, "text")
                    if (!resultDeferred.isCompleted) {
                        resultDeferred.complete(text)
                    }
                }

                override fun onError(exception: Exception?) {
                    if (!resultDeferred.isCompleted) resultDeferred.complete(null)
                }

                override fun onTimeout() {
                    if (!resultDeferred.isCompleted) resultDeferred.complete(null)
                }
            })

            // Strict 10-second max energy budget: closes early on command, sleeps after 10,000ms
            withTimeoutOrNull(10_000L) {
                resultDeferred.await()
            }
        } catch (e: IOException) {
            Log.w(TAG, "Vosk audio init failed: ${e.message}")
            null
        } finally {
            stopAndReleaseStream()
        }
    }

    private suspend fun ensureModelLoaded(): Model? {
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
                Log.w(TAG, "Vosk unpack skipped: ${exception.message}")
                deferred.complete(null)
            }
        )
        return deferred.await()
    }

    private fun parseVoskField(json: String?, field: String): String? {
        if (json.isNullOrBlank()) return null
        return runCatching {
            JSONObject(json).optString(field).trim().takeIf { it.isNotEmpty() }
        }.getOrNull()
    }

    private fun stopAndReleaseStream() {
        runCatching {
            speechService?.stop()
            speechService?.shutdown()
        }
        speechService = null
    }

    fun release() {
        stopAndReleaseStream()
        runCatching { voskModel?.close() }
        voskModel = null
    }

    companion object {
        private const val TAG = "VoskCommandRecognizer"
    }
}
