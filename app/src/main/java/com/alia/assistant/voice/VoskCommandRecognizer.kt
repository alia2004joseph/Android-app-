package com.alia.assistant.voice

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
                Log.w(TAG, "Grammar Recognizer init failed (${grammarErr.message}); using open vocab.")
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
                    val combined = if (prefix.isNotBlank()) "$prefix $partial" else partial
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
                        putCandidate("$prefixTop ${lastAlt.text}", lastAlt.confidence)
                    }
                    val suffixTop = segmentAltSets.drop(1).joinToString(" ") { it.first().text }
                    for (firstAlt in segmentAltSets.first()) {
                        putCandidate("${firstAlt.text} $suffixTop", firstAlt.confidence)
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
                Log.w(TAG, "Vosk unpack skipped: ${exception.message}")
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
            .replace(Regex("\\s+"), " ")
            .trim()

    private fun looksIncomplete(text: String): Boolean {
        val lower = text.trim().lowercase(Locale.US)
        if (lower.isBlank()) return false
        return TRAILING_INCOMPLETE_ENDINGS.any { lower == it || lower.endsWith(" $it") }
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
            alias.spokenAlias.lowercase(Locale.US).split(Regex("\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
            alias.targetContactName.lowercase(Locale.US).split(Regex("\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
        }

        // Inject locally saved app nickname aliases
        for (appAlias in AliaSettingsStore.getAppAliases(context)) {
            appAlias.spokenAlias.lowercase(Locale.US).split(Regex("\\s+")).forEach { tok ->
                val clean = tok.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) phrases.add(clean)
            }
            appAlias.targetAppName.lowercase(Locale.US).split(Regex("\\s+")).forEach { tok ->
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
                        val parts = name.split(Regex("\\s+"))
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
