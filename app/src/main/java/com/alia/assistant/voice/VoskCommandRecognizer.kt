package com.alia.assistant.voice

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.StorageService

/**
 * 100% OFFLINE command recognizer backed by Vosk.
 * Feeds directly off the shared AudioRecord stream (no SpeechService mic reopen delay),
 * asks Vosk for top-5 alternative hypotheses per phrase, and allows a natural 650ms pause
 * grace so multi-word commands ("lights on", "battery level", "set timer for 5 minutes")
 * aren't cut off after a single word.
 */
class VoskCommandRecognizer(private val context: Context) {

    private var voskModel: Model? = null
    private val modelMutex = Mutex()

    suspend fun preloadModel() {
        withContext(Dispatchers.IO) {
            ensureModelLoaded()
        }
    }

    suspend fun createSession(onPartialText: (String) -> Unit = {}): CommandSession? =
        withContext(Dispatchers.IO) {
            val model = ensureModelLoaded() ?: run {
                Log.i(TAG, "No offline Vosk model bundled at assets/model-en-us; returning null.")
                return@withContext null
            }
            runCatching {
                val recognizer = Recognizer(model, 16000.0f).apply {
                    setMaxAlternatives(5)
                }
                CommandSession(recognizer, onPartialText)
            }.getOrElse { error ->
                Log.w(TAG, "Failed to init Vosk Recognizer: ${error.message}")
                null
            }
        }

    inner class CommandSession(
        private val recognizer: Recognizer,
        private val onPartialText: (String) -> Unit
    ) {
        private val segmentAltSets = mutableListOf<List<String>>()
        private var lastPartial: String = ""
        private var lastSpeechActivityMs: Long = 0L

        @Volatile
        private var closed = false

        fun acceptAudio(samples: ShortArray, len: Int) {
            if (closed || len <= 0) return
            val isSegmentEnd = recognizer.acceptWaveForm(samples, len)
            val now = System.currentTimeMillis()
            if (isSegmentEnd) {
                val alts = parseAlternatives(recognizer.result)
                if (alts.isNotEmpty()) {
                    segmentAltSets.add(alts)
                    lastSpeechActivityMs = now
                    val combined = segmentAltSets.joinToString(" ") { it.first() }
                    onPartialText(combined)
                }
                lastPartial = ""
            } else {
                val partial = parsePartial(recognizer.partialResult)
                if (partial.isNotBlank()) {
                    lastSpeechActivityMs = now
                    val prefix = segmentAltSets.joinToString(" ") { it.first() }
                    val combined = if (prefix.isNotBlank()) "$prefix $partial" else partial
                    if (combined != lastPartial) {
                        lastPartial = combined
                        onPartialText(combined)
                    }
                }
            }
        }

        fun shouldFinish(nowMs: Long, sessionStartMs: Long): Boolean {
            if (nowMs - sessionStartMs >= MAX_SILENT_SAFETY_MS) return true
            val hasSpeech = segmentAltSets.isNotEmpty() || lastPartial.isNotBlank()
            return hasSpeech && lastSpeechActivityMs > 0L && (nowMs - lastSpeechActivityMs) >= SILENCE_GRACE_MS
        }

        fun finishAndGetCandidates(): List<String> {
            if (closed) return emptyList()
            val finalAlts = runCatching { parseAlternatives(recognizer.finalResult) }
                .getOrDefault(emptyList())
            if (finalAlts.isNotEmpty()) {
                segmentAltSets.add(finalAlts)
            }

            val candidates = linkedSetOf<String>()
            if (segmentAltSets.isNotEmpty()) {
                candidates.add(segmentAltSets.joinToString(" ") { it.first() }.trim())
                if (segmentAltSets.size == 1) {
                    candidates.addAll(segmentAltSets[0])
                } else {
                    val prefixTop = segmentAltSets.dropLast(1).joinToString(" ") { it.first() }
                    for (lastAlt in segmentAltSets.last()) {
                        candidates.add("$prefixTop $lastAlt".trim())
                    }
                    val suffixTop = segmentAltSets.drop(1).joinToString(" ") { it.first() }
                    for (firstAlt in segmentAltSets.first()) {
                        candidates.add("$firstAlt $suffixTop".trim())
                    }
                }
            }
            if (lastPartial.isNotBlank()) {
                candidates.add(lastPartial.trim())
            }
            close()
            return candidates.filter { it.isNotBlank() }.take(12)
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
                Log.w(TAG, "Vosk unpack skipped: ${exception.message}")
                deferred.complete(null)
            }
        )
        deferred.await()
    }

    private fun parseAlternatives(json: String?): List<String> {
        if (json.isNullOrBlank()) return emptyList()
        return runCatching {
            val obj = JSONObject(json)
            val out = linkedSetOf<String>()
            val arr = obj.optJSONArray("alternatives")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val text = arr.optJSONObject(i)?.optString("text")?.trim().orEmpty()
                    if (text.isNotEmpty()) out.add(text)
                }
            }
            val single = obj.optString("text").trim()
            if (single.isNotEmpty()) out.add(single)
            out.toList()
        }.getOrDefault(emptyList())
    }

    private fun parsePartial(json: String?): String {
        if (json.isNullOrBlank()) return ""
        return runCatching {
            JSONObject(json).optString("partial").trim()
        }.getOrDefault("")
    }

    fun release() {
        runCatching { voskModel?.close() }
        voskModel = null
    }

    companion object {
        private const val TAG = "VoskCommandRecognizer"
        private const val SILENCE_GRACE_MS = 650L
        private const val MAX_SILENT_SAFETY_MS = 10_000L
    }
}
