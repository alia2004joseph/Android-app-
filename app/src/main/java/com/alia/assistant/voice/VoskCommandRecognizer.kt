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
 * 100% OFFLINE 5-second command window recognizer using Vosk.
 * Never touches Google online SpeechRecognizer or network sockets.
 *
 * Place a compact offline Vosk model (e.g. vosk-model-small-en-us-0.15)
 * inside app/src/main/assets/model-en-us to enable live offline transcription.
 */
class VoskCommandRecognizer(private val context: Context) {

    private var voskModel: Model? = null
    private var speechService: SpeechService? = null

    suspend fun listenOnceFor5Seconds(): String? = withContext(Dispatchers.IO) {
        val model = ensureModelLoaded() ?: run {
            Log.i(TAG, "No offline Vosk model bundled at assets/model-en-us; returning null.")
            return@withContext null
        }

        val resultDeferred = CompletableDeferred<String?>()

        try {
            val recognizer = Recognizer(model, 16000.0f)
            speechService = SpeechService(recognizer, 16000.0f)

            speechService?.startListening(object : RecognitionListener {
                override fun onPartialResult(hypothesis: String?) = Unit

                override fun onResult(hypothesis: String?) {
                    val text = parseVoskText(hypothesis)
                    if (!text.isNullOrBlank() && !resultDeferred.isCompleted) {
                        resultDeferred.complete(text)
                    }
                }

                override fun onFinalResult(hypothesis: String?) {
                    val text = parseVoskText(hypothesis)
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

            // Strict 5-second energy budget: stop listening immediately after 5,000ms
            withTimeoutOrNull(5_000L) {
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

    private fun parseVoskText(json: String?): String? {
        if (json.isNullOrBlank()) return null
        return runCatching {
            JSONObject(json).optString("text").trim().takeIf { it.isNotEmpty() }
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
