package com.alia.assistant.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import androidx.core.content.ContextCompat
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OnlineStream
import com.k2fsa.sherpa.onnx.getFeatureConfig
import com.k2fsa.sherpa.onnx.getKeywordsFile
import com.k2fsa.sherpa.onnx.getKwsModelConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Low-CPU, 100% offline wake-word engine for "Hey Alia" backed by open-source
 * Sherpa-ONNX Keyword Spotting (no account, no company email, no AccessKey, no internet).
 *
 * Uses the compact 3.3M Zipformer English model bundled by GitHub Actions at:
 *   app/src/main/assets/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01/
 */
class WakeWordEngine(
    private val context: Context,
    private val onWakeWordTriggered: () -> Unit,
    private val onStatusChanged: (String) -> Unit = {},
    private val onAudioLevel: (Float) -> Unit = {}
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var keywordSpotter: KeywordSpotter? = null
    private var listenJob: Job? = null
    private val isRunning = java.util.concurrent.atomic.AtomicBoolean(false)
    private val sessionCounter = java.util.concurrent.atomic.AtomicLong(0L)

    @Volatile
    private var activeSessionId = 0L

    @Volatile
    private var audioRecord: AudioRecord? = null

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
            return
        }

        val mySession = sessionCounter.incrementAndGet()
        activeSessionId = mySession
        onStatusChanged("Loading offline wake model...")

        listenJob = scope.launch {
            var recorder: AudioRecord? = null
            var stream: OnlineStream? = null
            try {
                val spotter = ensureSpotterInitialized() ?: return@launch

                val sampleRate = 16000
                val minBuf = AudioRecord.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                )
                if (minBuf <= 0) {
                    Log.w(TAG, "AudioRecord buffer unavailable on this device.")
                    onStatusChanged("Wake error: Microphone buffer unavailable")
                    return@launch
                }

                val rec = openAudioRecord(sampleRate, minBuf * 2) ?: run {
                    onStatusChanged("Wake error: Microphone busy or unavailable")
                    return@launch
                }
                recorder = rec
                audioRecord = rec
                rec.startRecording()

                val activeStream = spotter.createStream()
                stream = activeStream
                val chunkSamples = (sampleRate * 0.1).toInt() // 100ms low-CPU chunks
                val shortBuffer = ShortArray(chunkSamples)
                var frameCounter = 0

                onStatusChanged("Wake mic active · Say \"Alia\" or \"Hey Alia\"")

                while (isActive) {
                    val read = rec.read(shortBuffer, 0, shortBuffer.size)
                    if (read > 0) {
                        var sumSq = 0.0
                        val floatSamples = FloatArray(read) { idx ->
                            val s = shortBuffer[idx].toDouble()
                            sumSq += s * s
                            shortBuffer[idx] / 32768.0f
                        }

                        frameCounter++
                        if (frameCounter % 2 == 0) {
                            val rms = kotlin.math.sqrt(sumSq / read) / 32768.0
                            val normalized = (rms * 14.0).toFloat().coerceIn(0f, 1f)
                            onAudioLevel(normalized)
                        }

                        activeStream.acceptWaveform(floatSamples, sampleRate)

                        while (spotter.isReady(activeStream)) {
                            spotter.decode(activeStream)
                            val detected = spotter.getResult(activeStream).keyword
                            if (detected.isNotBlank()) {
                                spotter.reset(activeStream)
                                onAudioLevel(0f)
                                onWakeWordTriggered()
                                return@launch
                            }
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Wake-word loop stopped: ${e.message}")
                onStatusChanged("Wake error: ${e.message ?: "Stopped"}")
            } finally {
                onAudioLevel(0f)
                if (activeSessionId == mySession) {
                    isRunning.set(false)
                }
                runCatching { stream?.release() }
                runCatching { recorder?.stop() }
                runCatching { recorder?.release() }
                if (audioRecord === recorder) audioRecord = null
            }
        }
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

    private fun ensureSpotterInitialized(): KeywordSpotter? {
        if (keywordSpotter != null) return keywordSpotter
        return runCatching {
            val modelConfig = getKwsModelConfig(type = 1)
                ?: error("Sherpa KWS model config unavailable")
            val config = KeywordSpotterConfig(
                featConfig = getFeatureConfig(sampleRate = 16000, featureDim = 80),
                modelConfig = modelConfig,
                keywordsFile = getKeywordsFile(type = 1),
                keywordsScore = 2.0f,
                keywordsThreshold = 0.08f
            )
            KeywordSpotter(assetManager = context.assets, config = config).also {
                keywordSpotter = it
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

    companion object {
        private const val TAG = "WakeWordEngine"
    }
}
