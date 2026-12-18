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
    private val onWakeWordTriggered: () -> Unit
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var keywordSpotter: KeywordSpotter? = null
    private var listenJob: Job? = null
    private val isRunning = java.util.concurrent.atomic.AtomicBoolean(false)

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
            return
        }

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
                    return@launch
                }

                val rec = try {
                    AudioRecord(
                        MediaRecorder.AudioSource.MIC,
                        sampleRate,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        minBuf * 2
                    )
                } catch (e: SecurityException) {
                    Log.w(TAG, "Mic permission missing: ${e.message}")
                    return@launch
                }
                recorder = rec

                if (rec.state != AudioRecord.STATE_INITIALIZED) {
                    rec.release()
                    Log.w(TAG, "AudioRecord failed to initialize; Test Alia remains active.")
                    return@launch
                }

                audioRecord = rec
                rec.startRecording()

                val activeStream = spotter.createStream()
                stream = activeStream
                val chunkSamples = (sampleRate * 0.1).toInt() // 100ms low-CPU chunks
                val shortBuffer = ShortArray(chunkSamples)

                while (isActive) {
                    val read = rec.read(shortBuffer, 0, shortBuffer.size)
                    if (read > 0) {
                        val floatSamples = FloatArray(read) { shortBuffer[it] / 32768.0f }
                        activeStream.acceptWaveform(floatSamples, sampleRate)

                        while (spotter.isReady(activeStream)) {
                            spotter.decode(activeStream)
                            val detected = spotter.getResult(activeStream).keyword
                            if (detected.isNotBlank()) {
                                spotter.reset(activeStream)
                                onWakeWordTriggered()
                                return@launch
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Wake-word loop stopped: ${e.message}")
            } finally {
                isRunning.set(false)
                runCatching { stream?.release() }
                runCatching { recorder?.stop() }
                runCatching { recorder?.release() }
                if (audioRecord === recorder) audioRecord = null
            }
        }
    }

    fun stop() {
        isRunning.set(false)
        listenJob?.cancel()
        listenJob = null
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
                keywordsScore = 1.5f,
                keywordsThreshold = 0.25f
            )
            KeywordSpotter(assetManager = context.assets, config = config).also {
                keywordSpotter = it
            }
        }.getOrElse { error ->
            Log.w(
                TAG,
                "Sherpa-ONNX KWS assets not loaded (${error.message}). Tap 'Test Alia' to test."
            )
            null
        }
    }

    companion object {
        private const val TAG = "WakeWordEngine"
    }
}
