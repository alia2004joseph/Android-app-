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
    STOPPED
}

object AliaServiceState {
    sealed class PendingPermission {
        data class ContactsAndCall(val originalTranscript: String) : PendingPermission()
        data class ExactAlarm(val originalTranscript: String) : PendingPermission()
    }

    data class State(
        val isServiceRunning: Boolean = false,
        val stoppedByNotificationSwipe: Boolean = false,
        val phase: ListeningPhase = ListeningPhase.STOPPED,
        val commandSecondsLeft: Int = 0,
        val lastHeardText: String = "",
        val lastResponseText: String = "",
        val wakeEngineStatus: String = "",
        val micLevel: Float = 0f,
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

    fun clearPendingPermission() {
        _state.update { it.copy(pendingPermissionPrompt = null) }
    }
}

/**
 * Foreground service that keeps "Hey Alia" wake-word detection active even when the screen is off.
 *
 * BATTERY & PLAY PROTECT DESIGN:
 * - Uses START_STICKY so Android restarts the service if reclaimed under memory pressure.
 * - Does NOT acquire any screen wakelock—lets the phone sleep normally.
 * - Runs low-CPU Sherpa-ONNX wake-word detection continuously (~2-5% battery/day).
 * - Only runs full offline Vosk speech recognition for up to 10 seconds after wake word, then sleeps again.
 * - Attaches a deleteIntent so swiping away the notification cleanly stops background listening.
 */
class AliaListeningService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var wakeWordEngine: WakeWordEngine
    private lateinit var voskRecognizer: VoskCommandRecognizer
    private lateinit var wakeFeedbackHelper: WakeFeedbackHelper
    private lateinit var siriOverlay: SiriListeningOverlay
    private var commandWindowJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        wakeFeedbackHelper = WakeFeedbackHelper(applicationContext)
        siriOverlay = SiriListeningOverlay(applicationContext)
        wakeWordEngine = WakeWordEngine(
            context = applicationContext,
            onWakeWordTriggered = {
                serviceScope.launch { onWakeWordDetected() }
            },
            onStatusChanged = { status ->
                AliaServiceState.updateState { it.copy(wakeEngineStatus = status) }
            },
            onAudioLevel = { level ->
                AliaServiceState.updateState { it.copy(micLevel = level) }
            }
        )
        voskRecognizer = VoskCommandRecognizer(applicationContext)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_BY_SWIPE -> {
                AliaServiceState.updateState {
                    it.copy(
                        isServiceRunning = false,
                        stoppedByNotificationSwipe = true,
                        phase = ListeningPhase.STOPPED,
                        commandSecondsLeft = 0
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
                onWakeWordDetected()
                return START_STICKY
            }
        }

        // Guard Android 14+ foregroundServiceType="microphone" requirement:
        // RECORD_AUDIO must already be granted before calling startForeground().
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
        startWakeWordLoop()
        return START_STICKY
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
        }.getOrElse {
            false
        }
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
                phase = ListeningPhase.WAKE_LISTENING
            )
        }
        wakeWordEngine.start()
    }

    /**
     * WAKE WORD HOOK ("Hey Alia"):
     * Called automatically by WakeWordEngine (Sherpa-ONNX KeywordSpotter) when
     * "Hey Alia" is detected, OR called manually when the user taps "Test Alia".
     *
     * Plays an instant soft chime + subtle vibration, pops up the Siri-style
     * floating glow (when Display over other apps is enabled), opens Vosk for
     * up to 10 seconds (closing immediately once a command is spoken), speaks
     * an offline reply, and returns to low-power standby.
     */
    fun onWakeWordDetected() {
        if (commandWindowJob?.isActive == true) return

        commandWindowJob = serviceScope.launch {
            // 1. Instant wake chime + subtle vibration + release wake-word mic handle
            wakeFeedbackHelper.playWakeChimeAndVibrate()
            wakeWordEngine.stop()
            delay(80L)

            var livePartial = ""
            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.COMMAND_WINDOW,
                    commandSecondsLeft = COMMAND_WINDOW_SECONDS,
                    lastHeardText = "Listening...",
                    lastResponseText = ""
                )
            }
            updateNotificationText("Listening for your command (10s)...")
            siriOverlay.showListening(secondsLeft = COMMAND_WINDOW_SECONDS, partialText = "Say a command...")

            // 2. Countdown UI + overlay timer alongside 10-second offline Vosk recognition
            val countdownJob = launch {
                for (sec in COMMAND_WINDOW_SECONDS downTo 1) {
                    AliaServiceState.updateState { it.copy(commandSecondsLeft = sec) }
                    updateNotificationText("Listening for your command (${sec}s)...")
                    siriOverlay.updateListening(
                        secondsLeft = sec,
                        partialText = livePartial.ifBlank { "Say a command..." }
                    )
                    delay(1000L)
                }
            }

            // 3. Run full offline recognition for at most 10,000ms (finishes immediately on utterance)
            val heardTranscript = voskRecognizer.listenOnceFor10Seconds { partial ->
                livePartial = partial
                serviceScope.launch {
                    AliaServiceState.updateState { it.copy(lastHeardText = partial) }
                    siriOverlay.updateListening(
                        secondsLeft = AliaServiceState.state.value.commandSecondsLeft,
                        partialText = partial
                    )
                }
            }
            countdownJob.cancel()

            if (!heardTranscript.isNullOrBlank()) {
                val reply = LocalIntentMatcher.executeCommand(applicationContext, heardTranscript)
                AliaServiceState.updateState {
                    it.copy(
                        lastHeardText = heardTranscript,
                        lastResponseText = reply
                    )
                }
                siriOverlay.showResult(heardTranscript, reply)
                wakeFeedbackHelper.speakOffline(reply)
            } else {
                val fallbackMsg = "Returning to low-power standby."
                AliaServiceState.updateState {
                    it.copy(
                        lastHeardText = "No command heard",
                        lastResponseText = fallbackMsg
                    )
                }
                siriOverlay.showResult("No command heard", fallbackMsg)
            }

            // 4. Resume low-power wake-word loop
            delay(150L)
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

        // When user swipes away notification on Android 13/14+, stop listening and explain in UI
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
            it.copy(isServiceRunning = false, phase = ListeningPhase.STOPPED, commandSecondsLeft = 0)
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val CHANNEL_ID = "alia_listening_channel"
        private const val NOTIFICATION_ID = 1001
        private const val COMMAND_WINDOW_SECONDS = 10
        private const val ACTION_STOP_BY_SWIPE = "com.alia.assistant.STOP_BY_SWIPE"
        private const val ACTION_TEST_WAKE_WORD = "com.alia.assistant.TEST_WAKE_WORD"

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
    }
}
