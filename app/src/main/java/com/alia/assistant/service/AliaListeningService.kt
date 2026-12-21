package com.alia.assistant.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.alia.assistant.MainActivity
import com.alia.assistant.intent.LocalIntentMatcher
import com.alia.assistant.ui.SiriListeningOverlay
import com.alia.assistant.voice.AliaSettingsStore
import com.alia.assistant.voice.AndroidOnDeviceSpeechEngine
import com.alia.assistant.voice.RecognitionCandidate
import com.alia.assistant.voice.RecognitionEngineMode
import com.alia.assistant.voice.VoskCommandRecognizer
import com.alia.assistant.voice.WakeFeedbackHelper
import com.alia.assistant.voice.WakeWordEngine
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

enum class ListeningPhase {
    WAKE_LISTENING,
    COMMAND_WINDOW,
    PROCESSING,
    NEEDS_CLARIFICATION,
    EXECUTING,
    MIC_RECOVERING,
    STOPPED
}

object AliaServiceState {
    sealed class PendingPermission {
        data class ContactsAndCall(val originalTranscript: String) : PendingPermission()
        data class ExactAlarm(val originalTranscript: String) : PendingPermission()
        data class AudioLibrary(val originalTranscript: String) : PendingPermission()
        data class WriteSettings(val originalTranscript: String) : PendingPermission()
    }

    data class State(
        val isServiceRunning: Boolean = false,
        val stoppedByNotificationSwipe: Boolean = false,
        val phase: ListeningPhase = ListeningPhase.STOPPED,
        val lastHeardText: String = "",
        val lastResponseText: String = "",
        val wakeEngineStatus: String = "",
        val activeWakeLabel: String = "Hey Alia & Alia",
        val micLevel: Float = 0f,
        val peakLevel: Float = 0f,
        val agcActive: Boolean = false,
        val micHealthy: Boolean = true,
        val sherpaFramesProcessed: Long = 0L,
        val wakeDetectionCount: Int = 0,
        val lastWakeKeyword: String = "",
        val effectiveThreshold: Float = 0.15f,
        val activeEngineName: String = RecognitionEngineMode.AUTO_OFFLINE.label,
        val offlineVoices: List<com.alia.assistant.voice.OfflineVoiceOption> = emptyList(),
        val musicSnapshot: com.alia.assistant.media.MusicPlaybackSnapshot = com.alia.assistant.media.MusicPlaybackSnapshot(),
        val lastCandidates: List<RecognitionCandidate> = emptyList(),
        val selectedIntentLabel: String = "",
        val clarificationPrompt: String = "",
        val clarificationOptions: List<LocalIntentMatcher.ClarificationOption> = emptyList(),
        val pendingPermissionPrompt: PendingPermission? = null
    )

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    fun updateState(transform: (State) -> State) {
        _state.update(transform)
    }

    fun requestContactsAndCallPermission(transcript: String) {
        _state.update { it.copy(pendingPermissionPrompt = PendingPermission.ContactsAndCall(transcript)) }
    }

    fun requestExactAlarmPermission(transcript: String) {
        _state.update { it.copy(pendingPermissionPrompt = PendingPermission.ExactAlarm(transcript)) }
    }

    fun requestAudioLibraryPermission(transcript: String) {
        _state.update { it.copy(pendingPermissionPrompt = PendingPermission.AudioLibrary(transcript)) }
    }

    fun requestWriteSettingsPermission(transcript: String) {
        _state.update { it.copy(pendingPermissionPrompt = PendingPermission.WriteSettings(transcript)) }
    }

    fun clearPendingPermission() {
        _state.update { it.copy(pendingPermissionPrompt = null) }
    }
}

class AliaListeningService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var wakeWordEngine: WakeWordEngine
    private lateinit var voskRecognizer: VoskCommandRecognizer
    private lateinit var androidOnDeviceEngine: AndroidOnDeviceSpeechEngine
    private lateinit var wakeFeedbackHelper: WakeFeedbackHelper
    private lateinit var siriOverlay: SiriListeningOverlay
    private var commandWindowJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        wakeFeedbackHelper = WakeFeedbackHelper(applicationContext)
        siriOverlay = SiriListeningOverlay(applicationContext)
        voskRecognizer = VoskCommandRecognizer(applicationContext)
        androidOnDeviceEngine = AndroidOnDeviceSpeechEngine()

        wakeWordEngine = WakeWordEngine(
            context = applicationContext,
            onWakeWordTriggered = { keyword ->
                serviceScope.launch { onWakeWordDetected(keyword) }
            },
            onStatusChanged = { status ->
                AliaServiceState.updateState { it.copy(wakeEngineStatus = status) }
            },
            onAudioLevel = { level ->
                AliaServiceState.updateState { it.copy(micLevel = level) }
            },
            onTelemetry = { telemetry ->
                AliaServiceState.updateState {
                    it.copy(
                        micLevel = telemetry.rmsLevel,
                        peakLevel = telemetry.peakLevel,
                        agcActive = telemetry.agcActive,
                        micHealthy = telemetry.micHealthy,
                        sherpaFramesProcessed = telemetry.sherpaFramesProcessed,
                        wakeDetectionCount = telemetry.wakeDetectionCount,
                        lastWakeKeyword = telemetry.lastWakeKeyword,
                        effectiveThreshold = telemetry.effectiveThreshold
                    )
                }
            },
            onMicRecoveryChanged = { recovering ->
                AliaServiceState.updateState { state ->
                    if (recovering && state.phase == ListeningPhase.WAKE_LISTENING) {
                        state.copy(phase = ListeningPhase.MIC_RECOVERING, micHealthy = false)
                    } else if (!recovering && state.phase == ListeningPhase.MIC_RECOVERING) {
                        state.copy(phase = ListeningPhase.WAKE_LISTENING, micHealthy = true)
                    } else {
                        state.copy(micHealthy = !recovering)
                    }
                }
            }
        )

        AliaServiceState.updateState {
            it.copy(
                stoppedByNotificationSwipe = AliaSettingsStore.wasStoppedByNotificationSwipe(applicationContext),
                effectiveThreshold = AliaSettingsStore.getEffectiveThreshold(applicationContext),
                activeWakeLabel = AliaSettingsStore.getActiveWakeDisplayLabel(applicationContext),
                activeEngineName = resolveActiveEngineDisplayName()
            )
        }

        serviceScope.launch(Dispatchers.IO) {
            voskRecognizer.preloadModel()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_BY_SWIPE -> {
                AliaSettingsStore.setStoppedByNotificationSwipe(applicationContext, true)
                AliaServiceState.updateState {
                    it.copy(
                        isServiceRunning = false,
                        stoppedByNotificationSwipe = true,
                        phase = ListeningPhase.STOPPED,
                        clarificationPrompt = "",
                        clarificationOptions = emptyList()
                    )
                }
                stopSelf()
                return START_NOT_STICKY
            }

            ACTION_TEST_WAKE_WORD -> {
                if (!ensureForegroundStarted()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                AliaSettingsStore.setStoppedByNotificationSwipe(applicationContext, false)
                onWakeWordDetected("MANUAL_TEST")
                return START_STICKY
            }

            ACTION_RELOAD_SENSITIVITY -> {
                wakeFeedbackHelper.applySavedVoice()
                AliaServiceState.updateState {
                    it.copy(
                        effectiveThreshold = AliaSettingsStore.getEffectiveThreshold(applicationContext),
                        activeWakeLabel = AliaSettingsStore.getActiveWakeDisplayLabel(applicationContext),
                        activeEngineName = resolveActiveEngineDisplayName(),
                        offlineVoices = wakeFeedbackHelper.getOfflineVoiceOptions()
                    )
                }
                wakeWordEngine.reloadSensitivity()
                return START_STICKY
            }

            ACTION_TEST_VOICE -> {
                wakeFeedbackHelper.applySavedVoice()
                AliaServiceState.updateState {
                    it.copy(offlineVoices = wakeFeedbackHelper.getOfflineVoiceOptions())
                }
                wakeFeedbackHelper.testCurrentVoice()
                return START_STICKY
            }

            ACTION_MUSIC_CONTROL -> {
                when (intent.getStringExtra(EXTRA_MUSIC_CMD)) {
                    "pause" -> com.alia.assistant.media.AliaMusicPlayer.pause(manual = true)
                    "resume" -> com.alia.assistant.media.AliaMusicPlayer.resume()
                    "next" -> com.alia.assistant.media.AliaMusicPlayer.next(applicationContext)
                    "previous" -> com.alia.assistant.media.AliaMusicPlayer.previous(applicationContext)
                    "stop" -> com.alia.assistant.media.AliaMusicPlayer.stop()
                }
                return START_STICKY
            }

            ACTION_RESET_CALIBRATION -> {
                wakeWordEngine.resetTelemetryCounters()
                return START_STICKY
            }

            ACTION_SELECT_CLARIFICATION -> {
                val index = intent.getIntExtra(EXTRA_OPTION_INDEX, -1)
                handleTappedClarification(index)
                return START_STICKY
            }

            ACTION_CANCEL_CLARIFICATION -> {
                cancelPendingClarification()
                return START_STICKY
            }
        }

        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasMic) {
            stopSelf()
            return START_NOT_STICKY
        }

        if (!ensureForegroundStarted()) {
            stopSelf()
            return START_NOT_STICKY
        }

        AliaSettingsStore.setStoppedByNotificationSwipe(applicationContext, false)
        startWakeWordLoop()
        return START_STICKY
    }

    private fun resolveActiveEngineDisplayName(): String {
        val mode = AliaSettingsStore.getEngineMode(applicationContext)
        return when (mode) {
            RecognitionEngineMode.AUTO_OFFLINE ->
                if (androidOnDeviceEngine.isAvailable(applicationContext)) {
                    "${androidOnDeviceEngine.displayName} (Auto)"
                } else {
                    "Vosk Offline (Auto Grammar)"
                }
            RecognitionEngineMode.ANDROID_ON_DEVICE ->
                if (androidOnDeviceEngine.isAvailable(applicationContext)) {
                    androidOnDeviceEngine.displayName
                } else {
                    "Vosk Offline (Grammar Fallback)"
                }
            RecognitionEngineMode.VOSK_OPEN -> "Vosk Offline (Open)"
            RecognitionEngineMode.VOSK_GRAMMAR -> "Vosk Offline (Grammar)"
        }
    }

    private fun ensureForegroundStarted(): Boolean {
        val notification = buildNotification("Alia is listening... Tap to open")
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            true
        }.getOrElse { false }
    }

    private fun updateNotificationText(text: String) {
        runCatching {
            val manager = getSystemService(NotificationManager::class.java)
            manager.notify(NOTIFICATION_ID, buildNotification(text))
        }
    }

    private fun startWakeWordLoop() {
        updateNotificationText("Alia is listening... Tap to open")
        AliaServiceState.updateState {
            it.copy(
                isServiceRunning = true,
                stoppedByNotificationSwipe = false,
                phase = ListeningPhase.WAKE_LISTENING,
                activeEngineName = resolveActiveEngineDisplayName()
            )
        }
        wakeWordEngine.start()
    }

    fun onWakeWordDetected(keywordLabel: String = "Wake") {
        if (commandWindowJob?.isActive == true) return

        commandWindowJob = serviceScope.launch {
            val startedMs = System.currentTimeMillis()
            val mode = AliaSettingsStore.getEngineMode(applicationContext)
            val engineLabel = resolveActiveEngineDisplayName()

            wakeWordEngine.markCommandPending()
            // Pause active local music so speaker audio does not pollute the mic during the command window
            com.alia.assistant.media.AliaMusicPlayer.pauseForVoiceCommand()
            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.COMMAND_WINDOW,
                    lastHeardText = "Listening...",
                    lastResponseText = "",
                    activeEngineName = engineLabel,
                    clarificationPrompt = "",
                    clarificationOptions = emptyList()
                )
            }
            updateNotificationText("Alia is listening...")

            val capture = captureOnceWithSelectedEngine(mode, isFollowUp = false)
            var candidates = capture.candidates
            var usedEngineLabel = engineLabel

            // Automatic open-vocabulary PCM retry when grammar decoding yields nothing
            if (capture.usedGrammar && candidates.isEmpty() && capture.capturedPcm.isNotEmpty()) {
                val retryCands = voskRecognizer.decodePcmOpenVocab(capture.capturedPcm)
                if (retryCands.isNotEmpty()) {
                    candidates = retryCands
                    usedEngineLabel = "$engineLabel (Open Retry)"
                }
            }

            if (candidates.isEmpty()) {
                wakeWordEngine.clearCommandPending()
                val fallbackMsg = "No command heard."
                AliaServiceState.updateState {
                    it.copy(
                        lastHeardText = "No command heard",
                        lastResponseText = fallbackMsg,
                        activeEngineName = usedEngineLabel,
                        lastCandidates = emptyList(),
                        selectedIntentLabel = "none"
                    )
                }
                AliaSettingsStore.appendDebugLog(applicationContext, "WAKE=$keywordLabel ENGINE=$usedEngineLabel -> (no speech)")
                siriOverlay.showResult("No command heard", fallbackMsg)
                returnToWakeListening()
                return@launch
            }

            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.PROCESSING,
                    lastCandidates = candidates
                )
            }

            var report = LocalIntentMatcher.executeBestMatchDetailed(applicationContext, candidates)

            // If grammar decoding produced an unmatched phrase (e.g. OOV app name), re-decode buffered PCM open-vocab
            if (capture.usedGrammar && !report.matchedAction && capture.capturedPcm.isNotEmpty()) {
                val retryCands = voskRecognizer.decodePcmOpenVocab(capture.capturedPcm)
                val existingTexts = candidates.map { it.text.lowercase() }.toSet()
                val fresh = retryCands.filter { it.text.lowercase() !in existingTexts }
                if (fresh.isNotEmpty()) {
                    val retryReport = LocalIntentMatcher.executeBestMatchDetailed(applicationContext, fresh)
                    usedEngineLabel = "$engineLabel (Open Retry)"
                    candidates = (candidates + fresh).take(10)
                    if (retryReport.matchedAction) {
                        report = retryReport
                    }
                }
            }

            val latencyMs = System.currentTimeMillis() - startedMs
            AliaServiceState.updateState {
                it.copy(
                    activeEngineName = usedEngineLabel,
                    lastCandidates = candidates
                )
            }
            AliaSettingsStore.appendDebugLog(
                applicationContext,
                "WAKE=$keywordLabel ENGINE=$usedEngineLabel (${latencyMs}ms) HEARD='${report.heardText}' INTENT=${report.intentLabel} ALTS=${candidates.joinToString(" | ") { it.text }}"
            )

            if (report.clarificationOptions.isNotEmpty()) {
                val isAppClarification = report.clarificationOptions.any { !it.packageName.isNullOrBlank() }
                val isMusicClarification = report.clarificationOptions.any { !it.trackUri.isNullOrBlank() }
                AliaServiceState.updateState {
                    it.copy(
                        phase = ListeningPhase.NEEDS_CLARIFICATION,
                        lastHeardText = report.heardText,
                        lastResponseText = report.replyText,
                        selectedIntentLabel = report.intentLabel,
                        clarificationPrompt = report.clarificationPrompt,
                        clarificationOptions = report.clarificationOptions
                    )
                }
                siriOverlay.showResult(report.heardText, report.clarificationPrompt)
                wakeFeedbackHelper.speakOffline(report.clarificationPrompt)
                delay(1500L)

                // Listen once for hands-free voice clarification if user hasn't tapped already
                if (AliaServiceState.state.value.clarificationOptions.isNotEmpty()) {
                    val followUp = captureOnceWithSelectedEngine(mode, isFollowUp = true).candidates
                    val activeOptions = AliaServiceState.state.value.clarificationOptions
                    if (followUp.isNotEmpty() && activeOptions.isNotEmpty()) {
                        var handled = false
                        for (cand in followUp) {
                            when (val sel = LocalIntentMatcher.resolveClarificationReply(cand.text, activeOptions)) {
                                is LocalIntentMatcher.ClarificationSelection.Selected -> {
                                    val reply = LocalIntentMatcher.openClarificationOption(applicationContext, sel.option)
                                    val tag = when {
                                        sel.option.trackUri != null -> "music_clarified"
                                        sel.option.packageName != null -> "app_clarified"
                                        else -> "call_clarified"
                                    }
                                    finishClarificationState(cand.text, reply, tag)
                                    handled = true
                                    break
                                }
                                is LocalIntentMatcher.ClarificationSelection.Cancelled -> {
                                    finishClarificationState(
                                        cand.text,
                                        if (isAppClarification || isMusicClarification) "Cancelled." else "Call cancelled.",
                                        when {
                                            isMusicClarification -> "music_cancelled"
                                            isAppClarification -> "app_cancelled"
                                            else -> "call_cancelled"
                                        }
                                    )
                                    handled = true
                                    break
                                }
                                is LocalIntentMatcher.ClarificationSelection.Unrecognized -> Unit
                            }
                        }
                        if (!handled) {
                            AliaServiceState.updateState {
                                it.copy(
                                    lastResponseText = when {
                                        isMusicClarification -> "Tap a song below to play, or say cancel."
                                        isAppClarification -> "Tap an app below to open, or say cancel."
                                        else -> "Tap a contact below to call, or say cancel."
                                    }
                                )
                            }
                        }
                    }
                }
                returnToWakeListening(keepClarificationCard = AliaServiceState.state.value.clarificationOptions.isNotEmpty())
                return@launch
            }

            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.EXECUTING,
                    lastHeardText = report.heardText,
                    lastResponseText = report.replyText,
                    selectedIntentLabel = report.intentLabel
                )
            }
            siriOverlay.showResult(report.heardText, report.replyText)
            wakeFeedbackHelper.speakOffline(report.replyText)
            returnToWakeListening()
        }
    }

    private data class CaptureResult(
        val candidates: List<RecognitionCandidate>,
        val capturedPcm: ShortArray,
        val usedGrammar: Boolean
    )

    private suspend fun captureOnceWithSelectedEngine(
        mode: RecognitionEngineMode,
        isFollowUp: Boolean
    ): CaptureResult {
        val useOnDeviceSystem = (mode == RecognitionEngineMode.ANDROID_ON_DEVICE || mode == RecognitionEngineMode.AUTO_OFFLINE) &&
            androidOnDeviceEngine.isAvailable(applicationContext)

        if (useOnDeviceSystem) {
            // Release AudioRecord briefly so system on-device SpeechRecognizer can bind the mic exclusively
            wakeWordEngine.stop()
            if (!isFollowUp) {
                wakeFeedbackHelper.playWakeChimeAndVibrate()
                delay(220L)
            }
            siriOverlay.showListening(partialText = if (isFollowUp) "Say name, number, or cancel..." else "Say a command...")
            val outcome = androidOnDeviceEngine.recognizeOnce(
                context = applicationContext,
                onPartial = { partial ->
                    serviceScope.launch {
                        AliaServiceState.updateState { it.copy(lastHeardText = partial) }
                        siriOverlay.updateListening(partial)
                    }
                }
            )
            return CaptureResult(outcome.candidates, ShortArray(0), usedGrammar = false)
        }

        val useGrammar = mode != RecognitionEngineMode.VOSK_OPEN
        val session = voskRecognizer.createSession(useGrammar = useGrammar) { partial ->
            serviceScope.launch {
                AliaServiceState.updateState { it.copy(lastHeardText = partial) }
                siriOverlay.updateListening(partialText = partial)
            }
        }

        if (!isFollowUp) {
            wakeFeedbackHelper.playWakeChimeAndVibrate()
        }
        siriOverlay.showListening(partialText = if (isFollowUp) "Say choice or tap on screen..." else "Say a command...")

        return if (session != null) {
            try {
                // 220 ms chime guard + skip stale pre-roll prevents the 90 ms wake chime from polluting Vosk
                val cands = wakeWordEngine.captureCommandWithOpenMic(
                    session = session,
                    chimeGuardMs = if (isFollowUp) 0L else 220L,
                    replayPreRoll = false
                )
                val pcm = session.getCapturedPcm()
                CaptureResult(cands, pcm, usedGrammar = useGrammar)
            } finally {
                session.close()
            }
        } else {
            CaptureResult(emptyList(), ShortArray(0), usedGrammar = useGrammar)
        }
    }

    private fun handleTappedClarification(index: Int) {
        val options = AliaServiceState.state.value.clarificationOptions
        val selected = options.getOrNull(index) ?: return
        val reply = LocalIntentMatcher.openClarificationOption(applicationContext, selected)
        val tag = when {
            selected.trackUri != null -> "music_clarified"
            selected.packageName != null -> "app_clarified"
            else -> "call_clarified"
        }
        finishClarificationState("Selected ${selected.displayName}", reply, tag)
    }

    private fun cancelPendingClarification() {
        val opts = AliaServiceState.state.value.clarificationOptions
        val isApp = opts.any { !it.packageName.isNullOrBlank() }
        val isMusic = opts.any { !it.trackUri.isNullOrBlank() }
        finishClarificationState(
            "Cancelled",
            if (isApp || isMusic) "Cancelled." else "Call cancelled.",
            when {
                isMusic -> "music_cancelled"
                isApp -> "app_cancelled"
                else -> "call_cancelled"
            }
        )
    }

    private fun finishClarificationState(heard: String, reply: String, intentLabel: String) {
        AliaServiceState.updateState {
            it.copy(
                lastHeardText = heard,
                lastResponseText = reply,
                selectedIntentLabel = intentLabel,
                clarificationPrompt = "",
                clarificationOptions = emptyList()
            )
        }
        siriOverlay.showResult(heard, reply)
        wakeFeedbackHelper.speakOffline(reply)
    }

    private fun returnToWakeListening(keepClarificationCard: Boolean = false) {
        wakeWordEngine.clearCommandPending()
        if (AliaServiceState.state.value.selectedIntentLabel !in setOf("music_pause", "music_stop")) {
            com.alia.assistant.media.AliaMusicPlayer.resumeAfterVoiceCommandIfPaused()
        } else {
            com.alia.assistant.media.AliaMusicPlayer.clearVoicePauseFlag()
        }
        if (wakeWordEngine.isLoopActive()) {
            updateNotificationText("Alia is listening... Tap to open")
            AliaServiceState.updateState {
                it.copy(
                    isServiceRunning = true,
                    phase = if (keepClarificationCard) ListeningPhase.NEEDS_CLARIFICATION else ListeningPhase.WAKE_LISTENING
                )
            }
        } else if (!AliaServiceState.state.value.stoppedByNotificationSwipe) {
            startWakeWordLoop()
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val swipeDeleteIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, AliaListeningService::class.java).apply { action = ACTION_STOP_BY_SWIPE },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Alia Offline Assistant")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openIntent)
            .setDeleteIntent(swipeDeleteIntent)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Alia Offline Listening",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps Hey Alia wake-word detection active offline"
                setShowBadge(false)
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        commandWindowJob?.cancel()
        siriOverlay.dismiss()
        wakeFeedbackHelper.release()
        voskRecognizer.release()
        wakeWordEngine.release()
        serviceScope.cancel()
        AliaServiceState.updateState {
            it.copy(isServiceRunning = false, phase = ListeningPhase.STOPPED)
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val CHANNEL_ID = "alia_listening_channel"
        private const val NOTIFICATION_ID = 1001
        private const val ACTION_STOP_BY_SWIPE = "com.alia.assistant.STOP_BY_SWIPE"
        private const val ACTION_TEST_WAKE_WORD = "com.alia.assistant.TEST_WAKE_WORD"
        private const val ACTION_RELOAD_SENSITIVITY = "com.alia.assistant.RELOAD_SENSITIVITY"
        private const val ACTION_RESET_CALIBRATION = "com.alia.assistant.RESET_CALIBRATION"
        private const val ACTION_TEST_VOICE = "com.alia.assistant.TEST_VOICE"
        private const val ACTION_MUSIC_CONTROL = "com.alia.assistant.MUSIC_CONTROL"
        private const val ACTION_SELECT_CLARIFICATION = "com.alia.assistant.SELECT_CLARIFICATION"
        private const val ACTION_CANCEL_CLARIFICATION = "com.alia.assistant.CANCEL_CLARIFICATION"
        private const val EXTRA_OPTION_INDEX = "option_index"
        private const val EXTRA_MUSIC_CMD = "music_cmd"

        fun start(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java)
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun triggerTestWakeWord(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_TEST_WAKE_WORD
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun reloadSensitivity(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_RELOAD_SENSITIVITY
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun testVoice(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_TEST_VOICE
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun sendMusicControl(context: Context, command: String) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_MUSIC_CONTROL
                    putExtra(EXTRA_MUSIC_CMD, command)
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun resetCalibrationCounters(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_RESET_CALIBRATION
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun selectClarificationOption(context: Context, index: Int) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_SELECT_CLARIFICATION
                    putExtra(EXTRA_OPTION_INDEX, index)
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun cancelClarification(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_CANCEL_CLARIFICATION
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }
    }
}
