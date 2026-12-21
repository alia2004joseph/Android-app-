package com.alia.assistant.voice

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
                        "Wake mic active · Threshold ${String.format(java.util.Locale.US, "%.2f", threshold)}"
                    )

                    while (isActive && isRunning.get()) {
                        val read = rec.read(rawBuffer, 0, rawBuffer.size)
                        if (read < 0) {
                            Log.w(TAG, "AudioRecord read error code=$read — restarting mic")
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
                    Log.w(TAG, "Wake-word mic cycle exception: ${e.message}")
                    if (isActive && isRunning.get()) {
                        onMicRecoveryChanged(true)
                        onStatusChanged("Mic recovering: ${e.message ?: "retrying"}")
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
                Log.w(TAG, "Mic permission missing: ${e.message}")
                return null
            } catch (e: Exception) {
                Log.w(TAG, "AudioRecord source $source failed: ${e.message}")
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
        val wakeKey = "${preset.id}|$customPhrase"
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
                Log.w(TAG, "Custom/preset wake word failed (${err.message}), rolling back to Hey Alia & Alia")
                onStatusChanged("Wake word rolled back to Hey Alia & Alia (${err.message ?: "unsupported"})")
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
                keywordsFile = "$assetDir/keywords.txt",
                keywordsScore = 2.0f,
                keywordsThreshold = threshold
            )
            KeywordSpotter(assetManager = context.assets, config = config).also {
                keywordSpotter = it
                loadedThreshold = threshold
                loadedWakeKey = "${WakeWordPreset.HEY_ALIA_BOTH.id}|"
            }
        }.getOrElse { error ->
            Log.w(
                TAG,
                "Sherpa-ONNX KWS assets not loaded (${error.message}). Tap 'Test Alia' to test."
            )
            onStatusChanged("Wake error: ${error.message ?: "Offline model failed"}")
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
                encoder = "$assetDir/$encoder",
                decoder = "$assetDir/$decoder",
                joiner = "$assetDir/$joiner"
            ),
            tokens = "$assetDir/tokens.txt",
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
                context.assets.open("$assetDir/$name").use { input ->
                    dest.outputStream().use { output -> input.copyTo(output) }
                }
            }
        }

        val keywordsPath = if (preset == WakeWordPreset.CUSTOM) {
            val piecesFile = File(targetDir, "bpe_pieces.txt")
            require(piecesFile.exists()) { "Custom wake vocabulary unavailable" }
            val pieces = CustomWakeWordEncoder.parsePieceScores(piecesFile.readText())
            val tokens = File(targetDir, "tokens.txt").readLines()
                .mapNotNull { it.trim().split(Regex("\\s+")).firstOrNull() }
                .filter { it.isNotEmpty() && it !in setOf("<blk>", "<sos/eos>", "<unk>") }
                .toSet()
            when (val encoded = CustomWakeWordEncoder.encode(customPhrase, pieces, tokens)) {
                is WakeWordEncodeResult.Success -> {
                    val out = File(targetDir, "keywords_active.txt")
                    out.writeText(encoded.keywordsLine + "\n")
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
