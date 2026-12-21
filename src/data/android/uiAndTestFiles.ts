import { AndroidProjectFile } from '../../types/alia';

export const UI_AND_TEST_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/com/alia/assistant/MainActivity.kt',
    name: 'MainActivity.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Single-Activity Jetpack Compose UI with semantic phase indicator, voice-reactive halo, tap-friendly contact clarification card, Voice Diagnostics tab/panel, and progressive permissions.',
    content: `package com.alia.assistant

import android.Manifest
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.alia.assistant.intent.LocalIntentMatcher
import com.alia.assistant.media.PlaybackStatus
import com.alia.assistant.service.AliaListeningService
import com.alia.assistant.service.AliaServiceState
import com.alia.assistant.service.ListeningPhase
import com.alia.assistant.ui.AliaColors
import com.alia.assistant.ui.AliaTheme
import com.alia.assistant.ui.BatterySetupScreen
import com.alia.assistant.ui.DiagnosticsScreen
import com.alia.assistant.voice.AliaSettingsStore

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        val prevHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            runCatching {
                getSharedPreferences("alia_diag", Context.MODE_PRIVATE)
                    .edit()
                    .putString("last_crash", throwable.stackTraceToString().take(1800))
                    .commit()
            }
            prevHandler?.uncaughtException(thread, throwable)
        }
        super.onCreate(savedInstanceState)
        setContent {
            AliaTheme {
                AliaAppRoot()
            }
        }
    }
}

private enum class AliaTab { ASSISTANT, COMMANDS, DIAGNOSTICS, SETTINGS }

@Composable
private fun AliaAppRoot() {
    val context = LocalContext.current
    val serviceState by AliaServiceState.state.collectAsState()
    var activeTab by remember { mutableStateOf(AliaTab.ASSISTANT) }

    var pendingCallCommand by remember { mutableStateOf<String?>(null) }
    var pendingAlarmCommand by remember { mutableStateOf<String?>(null) }
    var pendingAudioCommand by remember { mutableStateOf<String?>(null) }
    var pendingWriteSettingsCommand by remember { mutableStateOf<String?>(null) }
    val diagPrefs = remember { context.getSharedPreferences("alia_diag", Context.MODE_PRIVATE) }
    var lastCrashMessage by remember { mutableStateOf(diagPrefs.getString("last_crash", null)) }

    var hasMicPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        )
    }

    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ ->
        AliaListeningService.start(context)
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasMicPermission = granted
        if (granted) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                AliaListeningService.start(context)
            }
        }
    }

    val callPermissionsLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val allGranted = results[Manifest.permission.READ_CONTACTS] == true &&
            results[Manifest.permission.CALL_PHONE] == true
        val queued = pendingCallCommand
        pendingCallCommand = null
        if (allGranted && queued != null) {
            val report = LocalIntentMatcher.executeBestMatchDetailed(
                context,
                listOf(com.alia.assistant.voice.RecognitionCandidate(queued, null))
            )
            AliaServiceState.updateState {
                it.copy(
                    lastHeardText = report.heardText,
                    lastResponseText = report.replyText,
                    selectedIntentLabel = report.intentLabel,
                    clarificationPrompt = report.clarificationPrompt,
                    clarificationOptions = report.clarificationOptions
                )
            }
        }
    }

    val audioPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val queued = pendingAudioCommand
        pendingAudioCommand = null
        if (granted && queued != null) {
            val report = LocalIntentMatcher.executeBestMatchDetailed(
                context,
                listOf(com.alia.assistant.voice.RecognitionCandidate(queued, null))
            )
            AliaServiceState.updateState {
                it.copy(
                    lastHeardText = report.heardText,
                    lastResponseText = report.replyText,
                    selectedIntentLabel = report.intentLabel,
                    clarificationPrompt = report.clarificationPrompt,
                    clarificationOptions = report.clarificationOptions
                )
            }
        }
    }

    LaunchedEffect(hasMicPermission) {
        if (hasMicPermission && !serviceState.isServiceRunning && !AliaSettingsStore.wasStoppedByNotificationSwipe(context)) {
            AliaListeningService.start(context)
        }
    }

    LaunchedEffect(serviceState.pendingPermissionPrompt) {
        when (val prompt = serviceState.pendingPermissionPrompt) {
            is AliaServiceState.PendingPermission.ContactsAndCall -> {
                pendingCallCommand = prompt.originalTranscript
            }
            is AliaServiceState.PendingPermission.ExactAlarm -> {
                pendingAlarmCommand = prompt.originalTranscript
            }
            is AliaServiceState.PendingPermission.AudioLibrary -> {
                pendingAudioCommand = prompt.originalTranscript
            }
            is AliaServiceState.PendingPermission.WriteSettings -> {
                pendingWriteSettingsCommand = prompt.originalTranscript
            }
            null -> Unit
        }
    }

    Scaffold(
        containerColor = AliaColors.ObsidianBg,
        bottomBar = {
            NavigationBar(
                containerColor = AliaColors.SurfaceCard,
                contentColor = AliaColors.TextPrimary
            ) {
                NavigationBarItem(
                    selected = activeTab == AliaTab.ASSISTANT,
                    onClick = { activeTab = AliaTab.ASSISTANT },
                    icon = { Icon(Icons.Rounded.Mic, contentDescription = "Assistant") },
                    label = { Text("Alia") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AliaColors.VioletGlow,
                        selectedTextColor = AliaColors.TextPrimary,
                        indicatorColor = AliaColors.VioletAccent.copy(alpha = 0.22f)
                    )
                )
                NavigationBarItem(
                    selected = activeTab == AliaTab.COMMANDS,
                    onClick = { activeTab = AliaTab.COMMANDS },
                    icon = { Icon(Icons.Rounded.FormatListBulleted, contentDescription = "Commands") },
                    label = { Text("Commands") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AliaColors.VioletGlow,
                        selectedTextColor = AliaColors.TextPrimary,
                        indicatorColor = AliaColors.VioletAccent.copy(alpha = 0.22f)
                    )
                )
                NavigationBarItem(
                    selected = activeTab == AliaTab.DIAGNOSTICS,
                    onClick = { activeTab = AliaTab.DIAGNOSTICS },
                    icon = { Icon(Icons.Rounded.Tune, contentDescription = "Voice & Diagnostics") },
                    label = { Text("Voice") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AliaColors.VioletGlow,
                        selectedTextColor = AliaColors.TextPrimary,
                        indicatorColor = AliaColors.VioletAccent.copy(alpha = 0.22f)
                    )
                )
                NavigationBarItem(
                    selected = activeTab == AliaTab.SETTINGS,
                    onClick = { activeTab = AliaTab.SETTINGS },
                    icon = { Icon(Icons.Rounded.Settings, contentDescription = "Settings") },
                    label = { Text("Settings") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AliaColors.VioletGlow,
                        selectedTextColor = AliaColors.TextPrimary,
                        indicatorColor = AliaColors.VioletAccent.copy(alpha = 0.22f)
                    )
                )
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            when (activeTab) {
                AliaTab.ASSISTANT -> AssistantScreen(
                    hasMicPermission = hasMicPermission,
                    serviceState = serviceState,
                    onRequestMic = {
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    },
                    onTestAlia = {
                        if (!hasMicPermission) {
                            micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        } else {
                            AliaListeningService.triggerTestWakeWord(context)
                        }
                    },
                    onRestartService = { AliaListeningService.start(context) },
                    onOpenDiagnostics = { activeTab = AliaTab.DIAGNOSTICS },
                    onSelectClarification = { idx -> AliaListeningService.selectClarificationOption(context, idx) },
                    onCancelClarification = { AliaListeningService.cancelClarification(context) },
                    onMusicControl = { cmd -> AliaListeningService.sendMusicControl(context, cmd) }
                )

                AliaTab.COMMANDS -> CommandsListScreen(
                    activeWakeLabel = serviceState.activeWakeLabel,
                    onRunTestPhrase = { phrase ->
                        activeTab = AliaTab.ASSISTANT
                        val report = LocalIntentMatcher.executeBestMatchDetailed(
                            context,
                            listOf(com.alia.assistant.voice.RecognitionCandidate(phrase, null))
                        )
                        AliaServiceState.updateState {
                            it.copy(
                                lastHeardText = report.heardText,
                                lastResponseText = report.replyText,
                                selectedIntentLabel = report.intentLabel,
                                clarificationPrompt = report.clarificationPrompt,
                                clarificationOptions = report.clarificationOptions
                            )
                        }
                    }
                )

                AliaTab.DIAGNOSTICS -> DiagnosticsScreen(
                    context = context,
                    serviceState = serviceState,
                    onSensitivityChanged = { AliaListeningService.reloadSensitivity(context) },
                    onResetCalibration = { AliaListeningService.resetCalibrationCounters(context) },
                    onTestVoice = { AliaListeningService.testVoice(context) }
                )

                AliaTab.SETTINGS -> SettingsAndBatteryScreen(context = context)
            }

            if (!hasMicPermission) {
                FirstOpenMicPermissionDialog(
                    onAllowClick = {
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                )
            }

            if (pendingCallCommand != null) {
                AlertDialog(
                    onDismissRequest = {
                        pendingCallCommand = null
                        AliaServiceState.clearPendingPermission()
                    },
                    containerColor = AliaColors.SurfaceCard,
                    titleContentColor = AliaColors.TextPrimary,
                    textContentColor = AliaColors.TextSecondary,
                    title = { Text("Allow Contacts & Phone Access?") },
                    text = {
                        Text(
                            "Alia only asks for Contacts and Phone permissions when you ask to call someone. " +
                                "No contacts or call logs ever leave your device."
                        )
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                AliaServiceState.clearPendingPermission()
                                callPermissionsLauncher.launch(
                                    arrayOf(
                                        Manifest.permission.READ_CONTACTS,
                                        Manifest.permission.CALL_PHONE
                                    )
                                )
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
                        ) { Text("Allow Call Access") }
                    },
                    dismissButton = {
                        TextButton(onClick = {
                            pendingCallCommand = null
                            AliaServiceState.clearPendingPermission()
                        }) { Text("Cancel", color = AliaColors.TextSecondary) }
                    }
                )
            }

            if (pendingAlarmCommand != null) {
                AlertDialog(
                    onDismissRequest = {
                        pendingAlarmCommand = null
                        AliaServiceState.clearPendingPermission()
                    },
                    containerColor = AliaColors.SurfaceCard,
                    titleContentColor = AliaColors.TextPrimary,
                    textContentColor = AliaColors.TextSecondary,
                    title = { Text("Allow Exact Alarms?") },
                    text = {
                        Text(
                            "Alia needs exact alarm access only when you set an alarm by voice so it rings on time."
                        )
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                val cmd = pendingAlarmCommand
                                pendingAlarmCommand = null
                                AliaServiceState.clearPendingPermission()
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                                    val alarmMgr = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                                    if (!alarmMgr.canScheduleExactAlarms()) {
                                        runCatching {
                                            val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                                                data = Uri.parse("package:\${context.packageName}")
                                            }
                                            context.startActivity(intent)
                                        }
                                        return@Button
                                    }
                                }
                                if (cmd != null) LocalIntentMatcher.executeCommand(context, cmd)
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
                        ) { Text("Grant Alarm Access") }
                    },
                    dismissButton = {
                        TextButton(onClick = {
                            pendingAlarmCommand = null
                            AliaServiceState.clearPendingPermission()
                        }) { Text("Not now", color = AliaColors.TextSecondary) }
                    }
                )
            }

            if (pendingAudioCommand != null) {
                AlertDialog(
                    onDismissRequest = {
                        pendingAudioCommand = null
                        AliaServiceState.clearPendingPermission()
                    },
                    containerColor = AliaColors.SurfaceCard,
                    titleContentColor = AliaColors.TextPrimary,
                    textContentColor = AliaColors.TextSecondary,
                    title = { Text("Allow Music Library Access?") },
                    text = {
                        Text(
                            "Alia searches your saved phone songs strictly offline so she can play music by voice without internet access."
                        )
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                AliaServiceState.clearPendingPermission()
                                val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    Manifest.permission.READ_MEDIA_AUDIO
                                } else {
                                    Manifest.permission.READ_EXTERNAL_STORAGE
                                }
                                audioPermissionLauncher.launch(perm)
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
                        ) { Text("Allow Music Access") }
                    },
                    dismissButton = {
                        TextButton(onClick = {
                            pendingAudioCommand = null
                            AliaServiceState.clearPendingPermission()
                        }) { Text("Not now", color = AliaColors.TextSecondary) }
                    }
                )
            }

            if (pendingWriteSettingsCommand != null) {
                AlertDialog(
                    onDismissRequest = {
                        pendingWriteSettingsCommand = null
                        AliaServiceState.clearPendingPermission()
                    },
                    containerColor = AliaColors.SurfaceCard,
                    titleContentColor = AliaColors.TextPrimary,
                    textContentColor = AliaColors.TextSecondary,
                    title = { Text("Allow Screen Brightness Control?") },
                    text = {
                        Text(
                            "Alia needs Modify System Settings permission only when you adjust screen brightness by voice."
                        )
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                pendingWriteSettingsCommand = null
                                AliaServiceState.clearPendingPermission()
                                runCatching {
                                    val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).apply {
                                        data = Uri.parse("package:\${context.packageName}")
                                    }
                                    context.startActivity(intent)
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
                        ) { Text("Open Permission") }
                    },
                    dismissButton = {
                        TextButton(onClick = {
                            pendingWriteSettingsCommand = null
                            AliaServiceState.clearPendingPermission()
                        }) { Text("Not now", color = AliaColors.TextSecondary) }
                    }
                )
            }

            if (!lastCrashMessage.isNullOrBlank()) {
                AlertDialog(
                    onDismissRequest = {
                        lastCrashMessage = null
                        diagPrefs.edit().remove("last_crash").apply()
                    },
                    containerColor = AliaColors.SurfaceCard,
                    titleContentColor = AliaColors.TextPrimary,
                    textContentColor = AliaColors.TextSecondary,
                    title = { Text("Previous Crash Details") },
                    text = {
                        Text(text = lastCrashMessage ?: "", fontSize = 11.sp)
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                lastCrashMessage = null
                                diagPrefs.edit().remove("last_crash").apply()
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
                        ) { Text("Dismiss") }
                    }
                )
            }
        }
    }
}

@Composable
private fun AssistantScreen(
    hasMicPermission: Boolean,
    serviceState: AliaServiceState.State,
    onRequestMic: () -> Unit,
    onTestAlia: () -> Unit,
    onRestartService: () -> Unit,
    onOpenDiagnostics: () -> Unit,
    onSelectClarification: (Int) -> Unit,
    onCancelClarification: () -> Unit,
    onMusicControl: (String) -> Unit
) {
    val infiniteTransition = rememberInfiniteTransition(label = "mic_pulse")
    val pulseScale by infiniteTransition.animateFloat(
        initialValue = 1f,
        targetValue = if (serviceState.phase == ListeningPhase.COMMAND_WINDOW) 1.18f else 1.07f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (serviceState.phase == ListeningPhase.COMMAND_WINDOW) 850 else 2200),
            repeatMode = RepeatMode.Reverse
        ),
        label = "scale"
    )

    val wakeLabel = serviceState.activeWakeLabel.ifBlank { "Hey Alia & Alia" }
    val phaseBadgeLabel = when {
        !hasMicPermission -> "Mic Permission Needed"
        serviceState.stoppedByNotificationSwipe -> "Paused"
        serviceState.phase == ListeningPhase.COMMAND_WINDOW -> "Listening for command..."
        serviceState.phase == ListeningPhase.PROCESSING -> "Processing..."
        serviceState.phase == ListeningPhase.NEEDS_CLARIFICATION -> "Waiting for clarification"
        serviceState.phase == ListeningPhase.EXECUTING -> "Executing action"
        serviceState.phase == ListeningPhase.MIC_RECOVERING -> "Recovering microphone..."
        serviceState.isServiceRunning -> "Ready · Say \\"\$wakeLabel\\""
        else -> "Standby"
    }

    val phaseBadgeColor = when (serviceState.phase) {
        ListeningPhase.COMMAND_WINDOW -> AliaColors.VioletGlow
        ListeningPhase.NEEDS_CLARIFICATION -> Color(0xFFFBBF24)
        ListeningPhase.MIC_RECOVERING -> Color(0xFFF87171)
        ListeningPhase.EXECUTING -> Color(0xFF34D399)
        else -> AliaColors.TextSecondary
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Header + compact phase & engine indicator
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Spacer(modifier = Modifier.width(36.dp))
                Text(
                    text = "Alia",
                    fontSize = 28.sp,
                    fontWeight = FontWeight.Bold,
                    color = AliaColors.TextPrimary
                )
                IconButton(onClick = onOpenDiagnostics) {
                    Icon(
                        imageVector = Icons.Rounded.Tune,
                        contentDescription = "Voice Calibration & Diagnostics",
                        tint = AliaColors.VioletGlow
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = phaseBadgeLabel,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = phaseBadgeColor,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = "\${serviceState.activeEngineName} · 100% offline",
                fontSize = 11.sp,
                color = AliaColors.TextSecondary,
                textAlign = TextAlign.Center
            )
        }

        if (serviceState.stoppedByNotificationSwipe) {
            Spacer(modifier = Modifier.height(12.dp))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(AliaColors.SurfaceCard)
                    .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = "Background listening paused",
                    fontWeight = FontWeight.SemiBold,
                    color = AliaColors.TextPrimary
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Notification was swiped away. Tap below to resume offline wake detection.",
                    fontSize = 13.sp,
                    color = AliaColors.TextSecondary,
                    textAlign = TextAlign.Center
                )
                Spacer(modifier = Modifier.height(12.dp))
                Button(
                    onClick = onRestartService,
                    colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
                ) {
                    Text("Resume Listening Service")
                }
            }
        }

        // Center voice-reactive orb
        Spacer(modifier = Modifier.height(12.dp))
        val voiceScale = if (serviceState.phase == ListeningPhase.WAKE_LISTENING || serviceState.phase == ListeningPhase.COMMAND_WINDOW) {
            pulseScale + (serviceState.micLevel * 0.24f)
        } else {
            pulseScale
        }
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(204.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(188.dp)
                    .scale(voiceScale)
                    .clip(CircleShape)
                    .background(
                        Brush.radialGradient(
                            colors = listOf(
                                AliaColors.VioletAccent.copy(alpha = 0.42f),
                                Color.Transparent
                            )
                        )
                    )
            )
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(132.dp)
                    .clip(CircleShape)
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(AliaColors.VioletGlow, AliaColors.VioletAccent)
                        )
                    )
                    .border(2.dp, Color.White.copy(alpha = 0.25f), CircleShape)
                    .clickable {
                        if (!hasMicPermission) onRequestMic() else onTestAlia()
                    }
            ) {
                Icon(
                    imageVector = Icons.Rounded.Mic,
                    contentDescription = "Tap to test Alia",
                    tint = Color.White,
                    modifier = Modifier.size(50.dp)
                )
            }
        }

        // Interactive clarification card if contact match needs user choice
        if (serviceState.clarificationOptions.isNotEmpty()) {
            Spacer(modifier = Modifier.height(12.dp))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(AliaColors.SurfaceCard)
                    .border(1.dp, Color(0xFFFBBF24).copy(alpha = 0.55f), RoundedCornerShape(18.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    text = serviceState.clarificationPrompt.ifBlank { "Which contact did you mean?" },
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AliaColors.TextPrimary
                )
                serviceState.clarificationOptions.forEachIndexed { idx, opt ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(AliaColors.ObsidianBg)
                            .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(12.dp))
                            .clickable { onSelectClarification(idx) }
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = opt.displayName,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AliaColors.TextPrimary
                            )
                            Text(
                                text = when {
                                    opt.trackUri != null -> opt.phoneLabel
                                    opt.packageName != null -> opt.phoneLabel
                                    else -> "\${opt.phoneLabel} · \${opt.maskedNumber}"
                                },
                                fontSize = 12.sp,
                                color = AliaColors.TextSecondary
                            )
                        }
                        Text(
                            text = when {
                                opt.trackUri != null -> "Play"
                                opt.packageName != null -> "Open"
                                else -> "Call"
                            },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AliaColors.VioletGlow
                        )
                    }
                }
                TextButton(onClick = onCancelClarification) {
                    Text(
                        if (serviceState.clarificationOptions.any { !it.packageName.isNullOrBlank() || !it.trackUri.isNullOrBlank() }) {
                            "Cancel"
                        } else {
                            "Cancel Call"
                        },
                        color = AliaColors.TextSecondary
                    )
                }
            }
        }

        // Below orb: Heard + Reply card + Test button
        Spacer(modifier = Modifier.height(14.dp))
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(AliaColors.SurfaceCard)
                    .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(18.dp))
                    .padding(16.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "What Alia heard",
                        fontSize = 12.sp,
                        color = AliaColors.TextSecondary
                    )
                    if (serviceState.selectedIntentLabel.isNotBlank()) {
                        Text(
                            text = serviceState.selectedIntentLabel,
                            fontSize = 11.sp,
                            color = AliaColors.VioletGlow.copy(alpha = 0.85f)
                        )
                    }
                }
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = serviceState.lastHeardText.ifBlank { "Waiting for \\"\$wakeLabel\\"..." },
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AliaColors.TextPrimary
                )
                if (serviceState.lastResponseText.isNotBlank()) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = serviceState.lastResponseText,
                        fontSize = 14.sp,
                        color = AliaColors.VioletGlow
                    )
                }
            }

            if (serviceState.musicSnapshot.status != PlaybackStatus.IDLE) {
                val snap = serviceState.musicSnapshot
                Spacer(modifier = Modifier.height(10.dp))
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(AliaColors.SurfaceCard)
                        .border(1.dp, AliaColors.VioletAccent.copy(alpha = 0.5f), RoundedCornerShape(16.dp))
                        .padding(horizontal = 14.dp, vertical = 10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = snap.currentTitle.ifBlank { "Local Song" },
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AliaColors.TextPrimary,
                                maxLines = 1
                            )
                            Text(
                                text = "\${snap.currentArtist.ifBlank { "Phone Library" }} · \${if (snap.status == PlaybackStatus.PLAYING) "Playing" else "Paused"}",
                                fontSize = 11.sp,
                                color = AliaColors.TextSecondary,
                                maxLines = 1
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            IconButton(onClick = { onMusicControl("previous") }) {
                                Icon(Icons.Rounded.SkipPrevious, contentDescription = "Previous", tint = AliaColors.TextPrimary)
                            }
                            IconButton(onClick = {
                                onMusicControl(if (snap.status == PlaybackStatus.PLAYING) "pause" else "resume")
                            }) {
                                Icon(
                                    imageVector = if (snap.status == PlaybackStatus.PLAYING) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                    contentDescription = if (snap.status == PlaybackStatus.PLAYING) "Pause" else "Resume",
                                    tint = AliaColors.VioletGlow
                                )
                            }
                            IconButton(onClick = { onMusicControl("next") }) {
                                Icon(Icons.Rounded.SkipNext, contentDescription = "Next", tint = AliaColors.TextPrimary)
                            }
                            IconButton(onClick = { onMusicControl("stop") }) {
                                Icon(Icons.Rounded.Stop, contentDescription = "Stop", tint = AliaColors.TextSecondary)
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            Button(
                onClick = onTestAlia,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Icon(Icons.Rounded.PlayArrow, contentDescription = null)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Test Alia", fontWeight = FontWeight.SemiBold)
            }

            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = "100% offline · Zero internet permission",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary,
                textAlign = TextAlign.Center
            )
        }
    }
}

@Composable
private fun FirstOpenMicPermissionDialog(onAllowClick: () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.72f))
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(24.dp))
                .background(AliaColors.SurfaceCard)
                .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(24.dp))
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(
                imageVector = Icons.Rounded.Mic,
                contentDescription = null,
                tint = AliaColors.VioletGlow,
                modifier = Modifier.size(44.dp)
            )
            Spacer(modifier = Modifier.height(14.dp))
            Text(
                text = "Offline Microphone Access",
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = AliaColors.TextPrimary
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Alia needs mic to listen for Hey Alia offline.",
                fontSize = 15.sp,
                color = AliaColors.TextSecondary,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(18.dp))
            Button(
                onClick = onAllowClick,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Text("Allow Microphone Only")
            }
        }
    }
}

@Composable
private fun CommandsListScreen(
    activeWakeLabel: String,
    onRunTestPhrase: (String) -> Unit
) {
    val commands = remember {
        listOf(
            "Alia, could you switch on my flashlight?" to "Also works with light on, torch on, or I need some light",
            "Lights off" to "Also works with light off, kill the light, or torch off",
            "Play Kampala" to "Searches songs on your phone offline with built-in Pause / Next / Stop controls",
            "Play Eddy Kenzo on Spotify" to "Hands off search to Spotify, YouTube Music, VLC, Boomplay, or Samsung Music",
            "Pause music" to "Also works with resume, next song, previous song, and stop music",
            "Increase brightness" to "Also works with dim screen, lower brightness, max brightness, or set brightness to 50%",
            "What time is it" to "Speaks local phone time offline",
            "What day is today" to "Speaks today's day and date offline",
            "How much battery do I have left?" to "Reads exact battery percentage & charging status",
            "Set timer for 5 minutes" to "Starts an offline countdown timer in Clock",
            "Volume up" to "Also works with louder, volume down, mute, or unmute",
            "What is 25 plus 17" to "Solves quick everyday math offline",
            "Please call Joseph" to "Uses fuzzy/phonetic matching & asks when uncertain",
            "When I say Chris, I mean Christopher" to "Teaches Alia a local contact nickname",
            "Can you open WhatsApp for me?" to "Scans all installed apps with fuzzy/phonetic matching (even 'what's up')",
            "When I say chats, open WhatsApp" to "Teaches Alia a custom spoken nickname for any app",
            "Close app" to "Also works with go home, exit, minimize, or close WhatsApp (no extra permission)",
            "Turn on mobile data" to "Opens Android's Internet & Data control panel so you can tap the toggle (also 'turn off data' or 'control panel')",
            "Set alarm for 6:30 AM" to "Also understands wake me up at 7 or spoken times"
        )
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text(
                text = "Offline Voice Commands",
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = AliaColors.TextPrimary
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = "Say \\"\$activeWakeLabel\\" and speak naturally—pre-roll audio captures immediate speech.",
                fontSize = 13.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(8.dp))
        }
        items(commands) { (phrase, desc) ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(AliaColors.SurfaceCard)
                    .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(16.dp))
                    .clickable { onRunTestPhrase(phrase) }
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "\\"$phrase\\"",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AliaColors.TextPrimary
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(text = desc, fontSize = 12.sp, color = AliaColors.TextSecondary)
                }
                Icon(
                    imageVector = Icons.Rounded.PlayArrow,
                    contentDescription = "Test command",
                    tint = AliaColors.VioletGlow
                )
            }
        }
    }
}

@Composable
private fun SettingsAndBatteryScreen(context: Context) {
    val lifecycleOwner = LocalLifecycleOwner.current
    var overlayGranted by remember { mutableStateOf(Settings.canDrawOverlays(context)) }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                overlayGranted = Settings.canDrawOverlays(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Settings & Battery Setup",
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
            color = AliaColors.TextPrimary
        )

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(AliaColors.SurfaceCard)
                .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(16.dp))
                .padding(16.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Siri-Style Floating Overlay",
                    fontWeight = FontWeight.SemiBold,
                    color = AliaColors.TextPrimary
                )
                if (overlayGranted) {
                    Icon(
                        imageVector = Icons.Rounded.CheckCircle,
                        contentDescription = "Enabled",
                        tint = Color(0xFF22C55E)
                    )
                }
            }
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = if (overlayGranted) {
                    "Enabled: Alia pops up a glowing violet listening bar over any app when you say \\"Hey Alia\\"."
                } else {
                    "Allow \\"Display over other apps\\" so Alia shows a glowing Siri-style listening bar over any screen."
                },
                fontSize = 13.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(10.dp))
            Button(
                onClick = {
                    runCatching {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:\${context.packageName}")
                        )
                        context.startActivity(intent)
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Text(if (overlayGranted) "Manage Overlay Permission" else "Enable Floating Glow")
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(AliaColors.SurfaceCard)
                .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(16.dp))
                .padding(16.dp)
        ) {
            Text(
                text = "100% Offline Privacy Guarantee",
                fontWeight = FontWeight.SemiBold,
                color = AliaColors.TextPrimary
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = "Alia has zero INTERNET permission. Voice audio, transcripts, and contacts never leave your device.",
                fontSize = 13.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Pre-roll capture · Boot resume · Local contact aliases",
                fontSize = 12.sp,
                color = AliaColors.VioletGlow
            )
        }

        BatterySetupScreen(context = context)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/ui/DiagnosticsScreen.kt',
    name: 'DiagnosticsScreen.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'User-friendly Voice & Diagnostics screen with live mic telemetry, wake sensitivity calibration, offline engine selector, N-best candidates, local contact aliases, and opt-in text debug log.',
    content: `package com.alia.assistant.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.alia.assistant.service.AliaServiceState
import com.alia.assistant.voice.AliaSettingsStore
import com.alia.assistant.voice.AndroidOnDeviceSpeechEngine
import com.alia.assistant.voice.CustomWakeWordEncoder
import com.alia.assistant.voice.RecognitionEngineMode
import com.alia.assistant.voice.TtsVoiceMode
import com.alia.assistant.voice.WakeSensitivityPreset
import com.alia.assistant.voice.WakeWordPreset
import java.util.Locale

@Composable
fun DiagnosticsScreen(
    context: Context,
    serviceState: AliaServiceState.State,
    onSensitivityChanged: () -> Unit,
    onResetCalibration: () -> Unit,
    onTestVoice: () -> Unit
) {
    var selectedPreset by remember { mutableStateOf(AliaSettingsStore.getSensitivityPreset(context)) }
    var customThreshold by remember { mutableStateOf(AliaSettingsStore.getCustomThreshold(context)) }
    var selectedWakePreset by remember { mutableStateOf(AliaSettingsStore.getWakeWordPreset(context)) }
    var customWakeInput by remember { mutableStateOf(AliaSettingsStore.getCustomWakePhrase(context)) }
    var customWakeFeedback by remember { mutableStateOf<String?>(null) }
    var selectedVoiceMode by remember { mutableStateOf(AliaSettingsStore.getTtsVoiceMode(context)) }
    var selectedVoiceName by remember { mutableStateOf(AliaSettingsStore.getTtsVoiceName(context)) }
    var selectedEngine by remember { mutableStateOf(AliaSettingsStore.getEngineMode(context)) }
    var debugLoggingEnabled by remember { mutableStateOf(AliaSettingsStore.isTextDebugLoggingEnabled(context)) }
    var debugLogPreview by remember { mutableStateOf(AliaSettingsStore.readDebugLog(context)) }
    var aliases by remember { mutableStateOf(AliaSettingsStore.getAliases(context)) }
    var newAliasInput by remember { mutableStateOf("") }
    var newTargetInput by remember { mutableStateOf("") }
    var appAliases by remember { mutableStateOf(AliaSettingsStore.getAppAliases(context)) }
    var newAppAliasInput by remember { mutableStateOf("") }
    var newAppTargetInput by remember { mutableStateOf("") }

    val onDeviceAvailable = remember { AndroidOnDeviceSpeechEngine().isAvailable(context) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            text = "Voice & Diagnostics",
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
            color = AliaColors.TextPrimary
        )

        // 1. Live Microphone & Wake Health Card
        DiagnosticCard(title = "Microphone & Wake Status") {
            StatusRow("Listening State", serviceState.phase.name.replace("_", " "))
            StatusRow(
                "Microphone Health",
                if (serviceState.micHealthy) {
                    if (serviceState.agcActive) "Receiving audio (Hardware AGC ON)" else "Receiving audio (Software gain)"
                } else {
                    "Recovering from mic interruption"
                }
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Live Audio Level (\${(serviceState.micLevel * 100).toInt()}%) · Peak \${(serviceState.peakLevel * 100).toInt()}%",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(4.dp))
            LinearProgressIndicator(
                progress = { serviceState.micLevel.coerceIn(0f, 1f) },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(8.dp)
                    .clip(RoundedCornerShape(4.dp)),
                color = AliaColors.VioletGlow,
                trackColor = AliaColors.ObsidianBg
            )
            Spacer(modifier = Modifier.height(8.dp))
            StatusRow("Sherpa Frames Processed", serviceState.sherpaFramesProcessed.toString())
            StatusRow(
                "Wake Detections (Session)",
                "\${serviceState.wakeDetectionCount}\${if (serviceState.lastWakeKeyword.isNotBlank()) " (\${serviceState.lastWakeKeyword})" else ""}"
            )
            Spacer(modifier = Modifier.height(6.dp))
            OutlinedButton(
                onClick = onResetCalibration,
                border = androidx.compose.foundation.BorderStroke(1.dp, AliaColors.BorderHairline)
            ) {
                Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Reset Wake Counter")
            }
        }

        // 1b. Wake Word Picker (Presets + Custom Phrase)
        DiagnosticCard(title = "Wake Word (Offline)") {
            Text(
                text = "Active: \${serviceState.activeWakeLabel}. Non-default presets and custom phrases compile offline via Sherpa-ONNX.",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(6.dp))
            listOf(
                WakeWordPreset.HEY_ALIA_BOTH,
                WakeWordPreset.HEY_ALIA,
                WakeWordPreset.HEY_NOVA,
                WakeWordPreset.HEY_BUDDY,
                WakeWordPreset.HEY_JARVIS
            ).forEach { wp ->
                val isSelected = selectedWakePreset == wp
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 2.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isSelected) AliaColors.VioletAccent.copy(alpha = 0.22f) else AliaColors.ObsidianBg)
                        .border(
                            1.dp,
                            if (isSelected) AliaColors.VioletGlow else AliaColors.BorderHairline,
                            RoundedCornerShape(10.dp)
                        )
                        .clickable {
                            selectedWakePreset = wp
                            customWakeFeedback = null
                            AliaSettingsStore.setWakeWordPreset(context, wp)
                            onSensitivityChanged()
                        }
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = wp.label,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AliaColors.TextPrimary
                    )
                    if (isSelected) {
                        Text("Active", fontSize = 11.sp, color = AliaColors.VioletGlow, fontWeight = FontWeight.Bold)
                    }
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = customWakeInput,
                onValueChange = {
                    customWakeInput = it
                    customWakeFeedback = null
                },
                label = { Text("Custom wake phrase (e.g., Hey Maya)", fontSize = 11.sp) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(6.dp))
            Button(
                onClick = {
                    val normalized = CustomWakeWordEncoder.normalizePhrase(customWakeInput)
                    val letters = normalized.count { it in 'A'..'Z' }
                    val words = normalized.split(" ").filter { it.isNotBlank() }
                    when {
                        normalized.isEmpty() -> customWakeFeedback = "Enter English letters for your wake phrase."
                        letters < 4 -> customWakeFeedback = "Use at least 4 letters so Alia doesn't wake accidentally."
                        words.size > 4 -> customWakeFeedback = "Keep your wake phrase to 4 words or fewer."
                        else -> {
                            selectedWakePreset = WakeWordPreset.CUSTOM
                            AliaSettingsStore.setCustomWakePhrase(context, customWakeInput.trim())
                            customWakeFeedback = if (letters == 4) {
                                "Applied! Short phrase—Balanced or Noisy Space sensitivity recommended."
                            } else {
                                "Applied offline. If the engine cannot encode a word, Alia safely reverts to Hey Alia."
                            }
                            onSensitivityChanged()
                        }
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Text("Apply Wake Word")
            }
            if (!customWakeFeedback.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = customWakeFeedback ?: "",
                    fontSize = 11.sp,
                    color = AliaColors.VioletGlow
                )
            }
            if (serviceState.wakeEngineStatus.contains("reverted", ignoreCase = true) ||
                serviceState.wakeEngineStatus.contains("fallback", ignoreCase = true)
            ) {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = serviceState.wakeEngineStatus,
                    fontSize = 11.sp,
                    color = Color(0xFFFBBF24)
                )
            }
        }

        // 2. Wake-Word Sensitivity Calibration Card
        DiagnosticCard(title = "Wake Sensitivity Calibration") {
            Text(
                text = "Choose a room profile for \\"Hey Alia\\" and solo \\"Alia\\". Higher threshold reduces false triggers.",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(8.dp))
            listOf(
                WakeSensitivityPreset.QUIET,
                WakeSensitivityPreset.BALANCED,
                WakeSensitivityPreset.NOISY,
                WakeSensitivityPreset.CUSTOM
            ).forEach { preset ->
                val isSelected = selectedPreset == preset
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 3.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isSelected) AliaColors.VioletAccent.copy(alpha = 0.22f) else AliaColors.ObsidianBg)
                        .border(
                            1.dp,
                            if (isSelected) AliaColors.VioletGlow else AliaColors.BorderHairline,
                            RoundedCornerShape(10.dp)
                        )
                        .clickable {
                            selectedPreset = preset
                            AliaSettingsStore.setSensitivityPreset(context, preset)
                            onSensitivityChanged()
                        }
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = preset.label,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AliaColors.TextPrimary
                        )
                        Text(
                            text = preset.description,
                            fontSize = 11.sp,
                            color = AliaColors.TextSecondary
                        )
                    }
                    Text(
                        text = if (preset == WakeSensitivityPreset.CUSTOM) {
                            String.format(Locale.US, "%.2f", customThreshold)
                        } else {
                            String.format(Locale.US, "%.2f", preset.threshold)
                        },
                        fontSize = 12.sp,
                        color = AliaColors.VioletGlow,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            if (selectedPreset == WakeSensitivityPreset.CUSTOM) {
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "Custom Threshold: \${String.format(Locale.US, "%.2f", customThreshold)}",
                    fontSize = 12.sp,
                    color = AliaColors.VioletGlow
                )
                Slider(
                    value = customThreshold,
                    onValueChange = { customThreshold = it },
                    onValueChangeFinished = {
                        AliaSettingsStore.setCustomThreshold(context, customThreshold)
                        onSensitivityChanged()
                    },
                    valueRange = 0.08f..0.35f,
                    colors = SliderDefaults.colors(
                        thumbColor = AliaColors.VioletGlow,
                        activeTrackColor = AliaColors.VioletAccent
                    )
                )
            }
        }

        // 3. Offline Recognition Engine Card
        DiagnosticCard(title = "Offline Speech Engine") {
            RecognitionEngineMode.entries.forEach { mode ->
                val isSelected = selectedEngine == mode
                val disabled = mode == RecognitionEngineMode.ANDROID_ON_DEVICE && !onDeviceAvailable
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 3.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isSelected) AliaColors.VioletAccent.copy(alpha = 0.22f) else AliaColors.ObsidianBg)
                        .border(
                            1.dp,
                            if (isSelected) AliaColors.VioletGlow else AliaColors.BorderHairline,
                            RoundedCornerShape(10.dp)
                        )
                        .clickable(enabled = !disabled) {
                            selectedEngine = mode
                            AliaSettingsStore.setEngineMode(context, mode)
                            onSensitivityChanged()
                        }
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = mode.label,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (disabled) AliaColors.TextSecondary else AliaColors.TextPrimary
                        )
                        Text(
                            text = if (disabled) "Not supported or offline pack missing on this phone" else mode.description,
                            fontSize = 11.sp,
                            color = AliaColors.TextSecondary
                        )
                    }
                    if (isSelected) {
                        Text("Active", fontSize = 11.sp, color = AliaColors.VioletGlow, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        // 3b. Offline Assistant Voice Picker (Male / Female / System Default)
        DiagnosticCard(title = "Assistant Voice (Offline TTS)") {
            val matchingOfflineCount = serviceState.offlineVoices.count { it.genderHint == selectedVoiceMode }
            Text(
                text = "Only locally installed offline voices are shown—no internet speech packs used.",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf(TtsVoiceMode.DEFAULT, TtsVoiceMode.FEMALE, TtsVoiceMode.MALE).forEach { mode ->
                    val isSelected = selectedVoiceMode == mode
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (isSelected) AliaColors.VioletAccent.copy(alpha = 0.25f) else AliaColors.ObsidianBg)
                            .border(
                                1.dp,
                                if (isSelected) AliaColors.VioletGlow else AliaColors.BorderHairline,
                                RoundedCornerShape(10.dp)
                            )
                            .clickable {
                                selectedVoiceMode = mode
                                selectedVoiceName = ""
                                AliaSettingsStore.setTtsVoiceMode(context, mode)
                                onSensitivityChanged()
                            }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (mode == TtsVoiceMode.DEFAULT) "Default" else mode.label,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (isSelected) AliaColors.VioletGlow else AliaColors.TextPrimary
                        )
                    }
                }
            }
            if (selectedVoiceMode != TtsVoiceMode.DEFAULT && matchingOfflineCount == 0 && selectedVoiceName.isBlank()) {
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "No dedicated offline \${selectedVoiceMode.label.lowercase(Locale.US)} voice pack detected on this phone—Alia applies a subtle offline pitch shift instead.",
                    fontSize = 11.sp,
                    color = Color(0xFFFBBF24)
                )
            }
            if (serviceState.offlineVoices.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                serviceState.offlineVoices.take(6).forEach { opt ->
                    val isChosen = selectedVoiceName == opt.name
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (isChosen) AliaColors.VioletAccent.copy(alpha = 0.2f) else AliaColors.ObsidianBg)
                            .border(
                                1.dp,
                                if (isChosen) AliaColors.VioletGlow else AliaColors.BorderHairline,
                                RoundedCornerShape(8.dp)
                            )
                            .clickable {
                                selectedVoiceName = opt.name
                                AliaSettingsStore.setTtsVoiceName(context, opt.name)
                                onSensitivityChanged()
                            }
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(text = opt.label, fontSize = 12.sp, color = AliaColors.TextPrimary)
                        if (isChosen) {
                            Text("Selected", fontSize = 10.sp, color = AliaColors.VioletGlow, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = onTestVoice,
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Text("Test Voice")
            }
        }

        // 4. Last Recognition Trace (Candidates + Intent + Result)
        DiagnosticCard(title = "Last Command Trace") {
            StatusRow("Engine Used", serviceState.activeEngineName)
            StatusRow("Heard", serviceState.lastHeardText.ifBlank { "—" })
            StatusRow("Selected Intent", serviceState.selectedIntentLabel.ifBlank { "—" })
            StatusRow("Result", serviceState.lastResponseText.ifBlank { "—" })
            if (serviceState.lastCandidates.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "Alternative Candidates:",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AliaColors.TextPrimary
                )
                serviceState.lastCandidates.take(5).forEachIndexed { idx, cand ->
                    val confStr = cand.confidence?.let { " (" + String.format(Locale.US, "%.2f", it) + ")" }.orEmpty()
                    Text(
                        text = "\${idx + 1}. \${cand.text}\$confStr",
                        fontSize = 12.sp,
                        color = AliaColors.TextSecondary
                    )
                }
            }
        }

        // 5. Local Contact Aliases / Nicknames
        DiagnosticCard(title = "Contact Nicknames & Aliases") {
            Text(
                text = "Teach Alia locally (or say: \\"When I say Chris, I mean Christopher\\").",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = newAliasInput,
                    onValueChange = { newAliasInput = it },
                    label = { Text("When I say", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = newTargetInput,
                    onValueChange = { newTargetInput = it },
                    label = { Text("Contact name", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(modifier = Modifier.height(6.dp))
            Button(
                onClick = {
                    if (newAliasInput.isNotBlank() && newTargetInput.isNotBlank()) {
                        AliaSettingsStore.saveAlias(context, newAliasInput, newTargetInput)
                        aliases = AliaSettingsStore.getAliases(context)
                        newAliasInput = ""
                        newTargetInput = ""
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Save Nickname")
            }

            if (aliases.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                aliases.forEach { item ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "\\"\${item.spokenAlias}\\" → \${item.targetContactName}",
                            fontSize = 13.sp,
                            color = AliaColors.TextPrimary
                        )
                        IconButton(onClick = {
                            AliaSettingsStore.removeAlias(context, item.spokenAlias)
                            aliases = AliaSettingsStore.getAliases(context)
                        }) {
                            Icon(
                                Icons.Rounded.Delete,
                                contentDescription = "Remove alias",
                                tint = AliaColors.TextSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }

        // 5b. Local App Nicknames / Spoken Shortcuts
        DiagnosticCard(title = "App Nicknames & Shortcuts") {
            Text(
                text = "Map misheard or custom names to any app (or say: \\"When I say chats, open WhatsApp\\").",
                fontSize = 12.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = newAppAliasInput,
                    onValueChange = { newAppAliasInput = it },
                    label = { Text("When I say", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = newAppTargetInput,
                    onValueChange = { newAppTargetInput = it },
                    label = { Text("App name", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(modifier = Modifier.height(6.dp))
            Button(
                onClick = {
                    if (newAppAliasInput.isNotBlank() && newAppTargetInput.isNotBlank()) {
                        AliaSettingsStore.saveAppAlias(context, newAppAliasInput, newAppTargetInput)
                        appAliases = AliaSettingsStore.getAppAliases(context)
                        newAppAliasInput = ""
                        newAppTargetInput = ""
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
            ) {
                Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Save App Nickname")
            }

            if (appAliases.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                appAliases.forEach { item ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "\\"\${item.spokenAlias}\\" → \${item.targetAppName}",
                            fontSize = 13.sp,
                            color = AliaColors.TextPrimary
                        )
                        IconButton(onClick = {
                            AliaSettingsStore.removeAppAlias(context, item.spokenAlias)
                            appAliases = AliaSettingsStore.getAppAliases(context)
                        }) {
                            Icon(
                                Icons.Rounded.Delete,
                                contentDescription = "Remove app alias",
                                tint = AliaColors.TextSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }

        // 6. Opt-In Text Debug Log + Real-Device Test Procedure
        DiagnosticCard(title = "Opt-In Local Text Debug Log") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Save text transcripts locally (never audio)",
                    fontSize = 12.sp,
                    color = AliaColors.TextSecondary,
                    modifier = Modifier.weight(1f)
                )
                Switch(
                    checked = debugLoggingEnabled,
                    onCheckedChange = { enabled ->
                        debugLoggingEnabled = enabled
                        AliaSettingsStore.setTextDebugLoggingEnabled(context, enabled)
                        debugLogPreview = AliaSettingsStore.readDebugLog(context)
                    }
                )
            }
            if (debugLogPreview.isNotBlank()) {
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = debugLogPreview,
                    fontSize = 11.sp,
                    color = AliaColors.TextSecondary,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(AliaColors.ObsidianBg)
                        .padding(10.dp)
                )
                Spacer(modifier = Modifier.height(6.dp))
                TextButton(onClick = {
                    AliaSettingsStore.clearDebugLog(context)
                    debugLogPreview = ""
                }) {
                    Text("Clear Log", color = Color(0xFFF87171))
                }
            }
        }

        DiagnosticCard(title = "Real-Device Calibration Test Plan") {
            val steps = listOf(
                "1. Quiet room: Say 'Hey Alia' 5x and 'Alia' 5x at 0.5m and 1.5m; count hits above.",
                "2. Background noise: Switch to Noisy Space (0.21) near TV/fan; check false wakes stay 0.",
                "3. Rapid follow-up: Say 'Hey Alia lights on' with no pause.",
                "4. Natural phrasing: 'Alia, could you switch on my flashlight?', 'How much battery do I have left?'.",
                "5. Ambiguous contact: Say 'Call Joseph' and verify Alia asks which contact before dialing."
            )
            steps.forEach { s ->
                Text(text = s, fontSize = 12.sp, color = AliaColors.TextSecondary)
            }
        }
    }
}

@Composable
private fun DiagnosticCard(
    title: String,
    content: @Composable ColumnScope.() -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(AliaColors.SurfaceCard)
            .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(16.dp))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(
            text = title,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            color = AliaColors.TextPrimary
        )
        Spacer(modifier = Modifier.height(4.dp))
        content()
    }
}

@Composable
private fun StatusRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(text = label, fontSize = 12.sp, color = AliaColors.TextSecondary)
        Spacer(modifier = Modifier.width(12.dp))
        Text(
            text = value,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = AliaColors.TextPrimary
        )
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/ui/SiriListeningOverlay.kt',
    name: 'SiriListeningOverlay.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Floating Siri-style glowing violet listening bar displayed over any app via WindowManager when Display over other apps is enabled.',
    content: `package com.alia.assistant.ui

import android.animation.ObjectAnimator
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.alia.assistant.MainActivity

class SiriListeningOverlay(private val context: Context) {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var rootView: LinearLayout? = null
    private var orbView: View? = null
    private var titleView: TextView? = null
    private var subtitleView: TextView? = null
    private var pulseAnimator: ObjectAnimator? = null
    private val autoDismissRunnable = Runnable { dismissInternal() }

    fun showListening(partialText: String = "Say a command...") {
        mainHandler.post {
            mainHandler.removeCallbacks(autoDismissRunnable)
            if (!Settings.canDrawOverlays(context)) return@post
            ensureViewAdded()
            titleView?.text = "Alia is listening..."
            subtitleView?.text = partialText
        }
    }

    fun updateListening(partialText: String) {
        mainHandler.post {
            if (rootView == null) return@post
            titleView?.text = "Alia is listening..."
            subtitleView?.text = partialText
        }
    }

    fun showResult(heard: String, reply: String) {
        mainHandler.post {
            mainHandler.removeCallbacks(autoDismissRunnable)
            if (rootView == null) return@post
            titleView?.text = heard
            subtitleView?.text = reply
            mainHandler.postDelayed(autoDismissRunnable, 2600L)
        }
    }

    fun dismiss() {
        mainHandler.post {
            mainHandler.removeCallbacks(autoDismissRunnable)
            dismissInternal()
        }
    }

    private fun ensureViewAdded() {
        if (rootView != null) return

        val container = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(14), dp(18), dp(14))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(28).toFloat()
                setColor(Color.parseColor("#F2171128"))
                setStroke(dp(2), Color.parseColor("#A78BFA"))
            }
            elevation = dp(16).toFloat()
            setOnClickListener {
                runCatching {
                    val intent = Intent(context, MainActivity::class.java).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    }
                    context.startActivity(intent)
                }
            }
        }

        val orb = View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#A78BFA"))
            }
        }
        val orbParams = LinearLayout.LayoutParams(dp(20), dp(20)).apply {
            marginEnd = dp(14)
        }
        container.addView(orb, orbParams)

        val textStack = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }
        val title = TextView(context).apply {
            setTextColor(Color.parseColor("#F3F0FF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        val subtitle = TextView(context).apply {
            setTextColor(Color.parseColor("#C4B5FD"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        }
        textStack.addView(title)
        textStack.addView(subtitle)
        container.addView(
            textStack,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        )

        val pillWidth = (context.resources.displayMetrics.widthPixels - dp(32)).coerceAtLeast(dp(240))
        val params = WindowManager.LayoutParams(
            pillWidth,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = dp(48)
        }

        runCatching {
            windowManager.addView(container, params)
            rootView = container
            orbView = orb
            titleView = title
            subtitleView = subtitle
            pulseAnimator = ObjectAnimator.ofPropertyValuesHolder(
                orb,
                PropertyValuesHolder.ofFloat(View.SCALE_X, 1f, 1.35f),
                PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f, 1.35f),
                PropertyValuesHolder.ofFloat(View.ALPHA, 1f, 0.55f)
            ).apply {
                duration = 550L
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.REVERSE
                start()
            }
        }
    }

    private fun dismissInternal() {
        pulseAnimator?.cancel()
        pulseAnimator = null
        val view = rootView
        rootView = null
        orbView = null
        titleView = null
        subtitleView = null
        if (view != null) {
            runCatching { windowManager.removeView(view) }
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).toInt()
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/ui/BatterySetupScreen.kt',
    name: 'BatterySetupScreen.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      '3-step Tecno, Infinix, Itel, Samsung, Phone Master & HiOS Cleaner setup checklist opening Android battery and App Settings.',
    content: `package com.alia.assistant.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun BatterySetupScreen(context: Context) {
    val prefs = remember { context.getSharedPreferences("alia_battery_setup", Context.MODE_PRIVATE) }
    val powerManager = remember { context.getSystemService(Context.POWER_SERVICE) as PowerManager }

    var step1Done by remember {
        mutableStateOf(powerManager.isIgnoringBatteryOptimizations(context.packageName))
    }
    var step2Done by remember { mutableStateOf(prefs.getBoolean("step2_autostart", false)) }
    var step3Done by remember { mutableStateOf(prefs.getBoolean("step3_cleaner", false)) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        BatteryStepCard(
            stepTitle = "Step 1: Battery Optimization",
            description = "Set Alia to Unrestricted / Don't optimize",
            completed = step1Done,
            buttonLabel = "Open Battery Optimization",
            onActionClick = {
                runCatching {
                    val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                        data = Uri.parse("package:\${context.packageName}")
                    }
                    context.startActivity(intent)
                }.onFailure {
                    openAppDetailsSettings(context)
                }
                step1Done = true
            }
        )

        BatteryStepCard(
            stepTitle = "Step 2: Auto-start",
            description = "For Tecno/Infinix: Go to Settings > App Management > Alia > Auto-start > ON",
            completed = step2Done,
            buttonLabel = "Open App Settings",
            onActionClick = {
                openAppDetailsSettings(context)
                step2Done = true
                prefs.edit().putBoolean("step2_autostart", true).apply()
            }
        )

        BatteryStepCard(
            stepTitle = "Step 3: Cleaner Whitelist",
            description = "For Phone Master / HiOS Cleaner: Add Alia to Whitelist / Don't clean, otherwise it will kill Alia overnight",
            completed = step3Done,
            buttonLabel = "Open App Settings",
            onActionClick = {
                openAppDetailsSettings(context)
                step3Done = true
                prefs.edit().putBoolean("step3_cleaner", true).apply()
            }
        )
    }
}

private fun openAppDetailsSettings(context: Context) {
    runCatching {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:\${context.packageName}")
        }
        context.startActivity(intent)
    }
}

@Composable
private fun BatteryStepCard(
    stepTitle: String,
    description: String,
    completed: Boolean,
    buttonLabel: String,
    onActionClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(AliaColors.SurfaceCard)
            .border(1.dp, AliaColors.BorderHairline, RoundedCornerShape(16.dp))
            .padding(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stepTitle,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                color = AliaColors.TextPrimary
            )
            if (completed) {
                Icon(
                    imageVector = Icons.Rounded.CheckCircle,
                    contentDescription = "Completed",
                    tint = Color(0xFF22C55E)
                )
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        Text(text = description, fontSize = 13.sp, color = AliaColors.TextSecondary)
        Spacer(modifier = Modifier.height(12.dp))
        Button(
            onClick = onActionClick,
            colors = ButtonDefaults.buttonColors(containerColor = AliaColors.VioletAccent)
        ) {
            Text(buttonLabel)
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/ui/AliaTheme.kt',
    name: 'AliaTheme.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'Deep obsidian purple Material 3 Jetpack Compose theme tokens.',
    content: `package com.alia.assistant.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object AliaColors {
    val ObsidianBg = Color(0xFF0E091A)
    val SurfaceCard = Color(0xFF171128)
    val BorderHairline = Color(0xFF261D40)
    val VioletAccent = Color(0xFF8B5CF6)
    val VioletGlow = Color(0xFFA78BFA)
    val TextPrimary = Color(0xFFF3F0FF)
    val TextSecondary = Color(0xFFA69CC4)
}

private val AliaDarkScheme = darkColorScheme(
    primary = AliaColors.VioletAccent,
    secondary = AliaColors.VioletGlow,
    background = AliaColors.ObsidianBg,
    surface = AliaColors.SurfaceCard,
    onPrimary = Color.White,
    onBackground = AliaColors.TextPrimary,
    onSurface = AliaColors.TextPrimary
)

@Composable
fun AliaTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = AliaDarkScheme,
        content = content
    )
}
`,
  },
  {
    path: 'app/src/test/java/com/alia/assistant/voice/PcmPreRollBufferTest.kt',
    name: 'PcmPreRollBufferTest.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'JVM unit tests verifying circular ring buffer wraparound and cursor-based pre-roll extraction.',
    content: `package com.alia.assistant.voice

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class PcmPreRollBufferTest {

    @Test
    fun extractsExactSamplesAcrossWraparound() {
        val buf = PcmPreRollBuffer(capacitySamples = 8)
        buf.append(shortArrayOf(1, 2, 3, 4, 5))
        val mark = buf.currentCursor()
        buf.append(shortArrayOf(6, 7, 8, 9, 10))

        assertArrayEquals(shortArrayOf(6, 7, 8, 9, 10), buf.extractSince(mark))
    }

    @Test
    fun clampsStartCursorWhenOlderSamplesOverwritten() {
        val buf = PcmPreRollBuffer(capacitySamples = 4)
        val start = buf.currentCursor()
        buf.append(shortArrayOf(10, 20, 30, 40, 50, 60))

        assertArrayEquals(shortArrayOf(30, 40, 50, 60), buf.extractSince(start))
    }

    @Test
    fun clearResetsAvailableSamples() {
        val buf = PcmPreRollBuffer(capacitySamples = 6)
        buf.append(shortArrayOf(1, 2, 3))
        buf.clear()
        assertEquals(0, buf.extractSince(0L).size)
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/alia/assistant/intent/ContactResolverTest.kt',
    name: 'ContactResolverTest.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'JVM unit tests for fuzzy/phonetic contact ranking, saved aliases, multi-number disambiguation, and safety gating.',
    content: `package com.alia.assistant.intent

import com.alia.assistant.voice.ContactAlias
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ContactResolverTest {

    private val sampleContacts = listOf(
        ContactIdentity("1", "Mom", listOf(PhoneEntry("+256772418902", "Mobile"))),
        ContactIdentity("2", "Joseph Kizza", listOf(PhoneEntry("+256701222333", "Mobile"), PhoneEntry("+256782444555", "Work"))),
        ContactIdentity("3", "Joseph Mukasa", listOf(PhoneEntry("+256752666777", "Mobile"))),
        ContactIdentity("4", "Christopher Wasswa", listOf(PhoneEntry("+256774888999", "Mobile"))),
        ContactIdentity("5", "Sarah Namukasa", listOf(PhoneEntry("+256704119384", "Mobile")))
    )

    @Test
    fun exactSingleNumberMatchAutoDials() {
        val res = ContactResolver.resolve("Mom", sampleContacts)
        assertTrue(res is ContactResolution.DirectDial)
        val dial = res as ContactResolution.DirectDial
        assertEquals("Mom", dial.contact.displayName)
    }

    @Test
    fun ambiguousSharedFirstNameTriggersClarificationInsteadOfBlindDial() {
        val res = ContactResolver.resolve("Joseph", sampleContacts)
        assertTrue(res is ContactResolution.NeedsClarification)
        val clar = res as ContactResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun multiNumberContactRequestsNumberChoice() {
        val res = ContactResolver.resolve("Joseph Kizza", sampleContacts)
        assertTrue(res is ContactResolution.NeedsClarification)
        val clar = res as ContactResolution.NeedsClarification
        assertEquals("Joseph Kizza", clar.numberChoicesForSingleContact?.displayName)
    }

    @Test
    fun phoneticAndMisspellingMatchesSarahAndJosephMukasa() {
        val resSara = ContactResolver.resolve("Sara", sampleContacts)
        assertTrue(resSara is ContactResolution.DirectDial || resSara is ContactResolution.NeedsClarification)
        val top = ContactResolver.scoreAndRankCandidates("Josef Mukasa", sampleContacts).first()
        assertEquals("Joseph Mukasa", top.contact.displayName)
    }

    @Test
    fun savedAliasMapsChrisToChristopher() {
        val aliases = listOf(ContactAlias("Chris", "Christopher"))
        val res = ContactResolver.resolve("Chris", sampleContacts, aliases)
        assertTrue(res is ContactResolution.DirectDial)
        val dial = res as ContactResolution.DirectDial
        assertEquals("Christopher Wasswa", dial.contact.displayName)
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/alia/assistant/intent/InstalledAppResolverTest.kt',
    name: 'InstalledAppResolverTest.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'JVM unit tests for phonetic app mishearing aliases (WhatsApp), custom app nicknames, fuzzy matches, close ties, and no-match safety.',
    content: `package com.alia.assistant.intent

import com.alia.assistant.voice.AppAlias
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class InstalledAppResolverTest {

    private val sampleApps = listOf(
        InstalledAppEntry("com.whatsapp", "WhatsApp"),
        InstalledAppEntry("com.whatsapp.w4b", "WhatsApp Business"),
        InstalledAppEntry("com.google.android.youtube", "YouTube"),
        InstalledAppEntry("org.telegram.messenger", "Telegram"),
        InstalledAppEntry("com.zhiliaoapp.musically", "TikTok"),
        InstalledAppEntry("com.mtn.momo", "MTN MoMo"),
        InstalledAppEntry("com.mtn.uganda", "MTN Uganda")
    )

    @Test
    fun misheardWhatsAppPhrasesResolveDirectlyToWhatsApp() {
        listOf("what's up", "what app", "whats app", "what stop", "watts app").forEach { spoken ->
            val res = InstalledAppResolver.resolve(spoken, sampleApps)
            assertTrue("Expected DirectOpen for '$spoken' but got $res", res is AppResolution.DirectOpen)
            assertEquals("com.whatsapp", (res as AppResolution.DirectOpen).app.packageName)
        }
    }

    @Test
    fun whatsAppBusinessOpensBusinessApp() {
        val res = InstalledAppResolver.resolve("whatsapp business", sampleApps)
        assertTrue(res is AppResolution.DirectOpen)
        assertEquals("com.whatsapp.w4b", (res as AppResolution.DirectOpen).app.packageName)
    }

    @Test
    fun customAppAliasOverridesAndResolvesDirectly() {
        val aliases = listOf(AppAlias("chats", "WhatsApp", "com.whatsapp"))
        val res = InstalledAppResolver.resolve("chats", sampleApps, aliases)
        assertTrue(res is AppResolution.DirectOpen)
        assertEquals("WhatsApp", (res as AppResolution.DirectOpen).app.displayName)
    }

    @Test
    fun ambiguousPrefixTriggersClarificationInsteadOfGuessing() {
        val res = InstalledAppResolver.resolve("mtn", sampleApps)
        assertTrue(res is AppResolution.NeedsClarification)
        val clar = res as AppResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun unknownAppReturnsNoMatch() {
        val res = InstalledAppResolver.resolve("banana spacecraft", sampleApps)
        assertTrue(res is AppResolution.NoMatch)
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/alia/assistant/intent/LocalIntentMatcherTest.kt',
    name: 'LocalIntentMatcherTest.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'JVM unit tests verifying natural everyday commands, close-app safety, app/contact alias teaching, math, timers, alarms, and clarification replies.',
    content: `package com.alia.assistant.intent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalIntentMatcherTest {

    @Test
    fun naturalFlashlightVariationsWork() {
        val i1 = LocalIntentMatcher.parseIntent("Alia, could you switch on my flashlight?")
        assertEquals(ParsedIntent.Flashlight(true), i1)

        val i2 = LocalIntentMatcher.parseIntent("I need some light")
        assertEquals(ParsedIntent.Flashlight(true), i2)

        val i3 = LocalIntentMatcher.parseIntent("Hey Alia turn off the torch")
        assertEquals(ParsedIntent.Flashlight(false), i3)

        val i4 = LocalIntentMatcher.parseIntent("close the light")
        assertEquals(ParsedIntent.Flashlight(false), i4)
    }

    @Test
    fun closeAppAndGoHomeDoNotCollideWithFlashlight() {
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("close app"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("close this app"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("close WhatsApp"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("go home"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("minimize"))
    }

    @Test
    fun mobileDataAndControlPanelOpenInternetPanel() {
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("turn on mobile data"))
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("turn off data connection"))
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("close data"))
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("open control panel"))
        assertEquals(ParsedIntent.DateQuery, LocalIntentMatcher.parseIntent("what is the date"))
    }

    @Test
    fun naturalBatteryAndAppVariationsWork() {
        assertTrue(LocalIntentMatcher.parseIntent("How much battery do I have left?") is ParsedIntent.Battery)
        val app = LocalIntentMatcher.parseIntent("Can you open WhatsApp for me?")
        assertTrue(app is ParsedIntent.OpenAppQuery && app.query.equals("WhatsApp", ignoreCase = true))
        val misheard = LocalIntentMatcher.parseIntent("open what's up")
        assertTrue(misheard is ParsedIntent.OpenAppQuery && misheard.query.equals("what's up", ignoreCase = true))
        val bare = LocalIntentMatcher.parseIntent("what's up")
        assertTrue(bare is ParsedIntent.OpenAppQuery)
        val tg = LocalIntentMatcher.parseIntent("Please open Telegram")
        assertTrue(tg is ParsedIntent.OpenAppQuery && tg.query.equals("Telegram", ignoreCase = true))
    }

    @Test
    fun aliasTeachingExtractsContactAndAppAliases() {
        val res = LocalIntentMatcher.parseIntent("When I say Chris, I mean Christopher")
        assertTrue(res is ParsedIntent.TeachAlias)
        val alias = res as ParsedIntent.TeachAlias
        assertEquals("Chris", alias.spokenAlias)
        assertEquals("Christopher", alias.targetName)

        val appRes = LocalIntentMatcher.parseIntent("When I say chats, open WhatsApp")
        assertTrue(appRes is ParsedIntent.TeachAppAlias)
        val appAlias = appRes as ParsedIntent.TeachAppAlias
        assertEquals("chats", appAlias.spokenAlias)
        assertEquals("WhatsApp", appAlias.targetAppName)
    }

    @Test
    fun offlineMathAndTimerWork() {
        val math = LocalIntentMatcher.parseIntent("What is twenty five plus seventeen")
        assertTrue(math is ParsedIntent.MathQuery)
        assertEquals("42", (math as ParsedIntent.MathQuery).formattedAnswer)

        val timer = LocalIntentMatcher.parseIntent("Set timer for five minutes")
        assertTrue(timer is ParsedIntent.Timer)
        assertEquals(300, (timer as ParsedIntent.Timer).seconds)
    }

    @Test
    fun clarificationReplyMatchesNumberAndLabel() {
        val options = listOf(
            LocalIntentMatcher.ClarificationOption("1", "Joseph Kizza", "Mobile", "+256 ••• 333", "+256701222333"),
            LocalIntentMatcher.ClarificationOption("2", "Joseph Mukasa", "Work", "+256 ••• 777", "+256752666777")
        )
        val s1 = LocalIntentMatcher.resolveClarificationReply("the second one", options)
        assertTrue(s1 is LocalIntentMatcher.ClarificationSelection.Selected)
        assertEquals("Joseph Mukasa", (s1 as LocalIntentMatcher.ClarificationSelection.Selected).option.displayName)

        val s2 = LocalIntentMatcher.resolveClarificationReply("cancel please", options)
        assertTrue(s2 is LocalIntentMatcher.ClarificationSelection.Cancelled)
    }

    @Test
    fun playMusicAndControlsWork() {
        val song = LocalIntentMatcher.parseIntent("play Kampala")
        assertTrue(song is ParsedIntent.PlayMusic)
        assertEquals("Kampala", (song as ParsedIntent.PlayMusic).query)
        assertEquals(null, song.appHint)

        val appSong = LocalIntentMatcher.parseIntent("play Eddy Kenzo on Spotify")
        assertTrue(appSong is ParsedIntent.PlayMusic)
        assertEquals("Eddy Kenzo", (appSong as ParsedIntent.PlayMusic).query)
        assertEquals("Spotify", appSong.appHint)

        assertEquals(ParsedIntent.MusicControl(MusicControlAction.PAUSE), LocalIntentMatcher.parseIntent("pause music"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.RESUME), LocalIntentMatcher.parseIntent("resume"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.NEXT), LocalIntentMatcher.parseIntent("next song"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.PREVIOUS), LocalIntentMatcher.parseIntent("previous song"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.STOP), LocalIntentMatcher.parseIntent("stop music"))
    }

    @Test
    fun brightnessCommandsDoNotCollideWithLightsOrVolume() {
        assertEquals(ParsedIntent.Brightness(BrightnessMode.UP), LocalIntentMatcher.parseIntent("brightness up"))
        assertEquals(ParsedIntent.Brightness(BrightnessMode.DOWN), LocalIntentMatcher.parseIntent("dim screen"))
        assertEquals(ParsedIntent.Brightness(BrightnessMode.MAX, 100), LocalIntentMatcher.parseIntent("max brightness"))
        assertEquals(ParsedIntent.Brightness(BrightnessMode.SET_PERCENT, 50), LocalIntentMatcher.parseIntent("set brightness to 50 percent"))
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/alia/assistant/voice/CustomWakeWordEncoderTest.kt',
    name: 'CustomWakeWordEncoderTest.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'JVM unit tests for offline SentencePiece/BPE custom wake phrase validation and Viterbi piece encoding.',
    content: `package com.alia.assistant.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CustomWakeWordEncoderTest {

    private val samplePieces = mapOf(
        "▁HEY" to -1.2f,
        "▁MA" to -2.0f,
        "YA" to -1.8f,
        "▁MAYA" to -0.9f,
        "▁N" to -3.0f,
        "O" to -3.0f,
        "V" to -3.0f,
        "A" to -3.0f,
        "▁NO" to -1.5f,
        "VA" to -1.4f
    )

    @Test
    fun rejectsEmptyShortAndTooManyWords() {
        assertTrue(CustomWakeWordEncoder.encode("", samplePieces) is WakeWordEncodeResult.Invalid)
        assertTrue(CustomWakeWordEncoder.encode("Hi", samplePieces) is WakeWordEncodeResult.Invalid)
        assertTrue(CustomWakeWordEncoder.encode("hey one two three four", samplePieces) is WakeWordEncodeResult.Invalid)
    }

    @Test
    fun selectsHighestScoreViterbiPieces() {
        val result = CustomWakeWordEncoder.encode("Hey Maya", samplePieces)
        assertTrue(result is WakeWordEncodeResult.Success)
        val ok = result as WakeWordEncodeResult.Success
        assertEquals(listOf("▁HEY", "▁MAYA"), ok.tokens)
        assertTrue(ok.keywordsLine.contains("@HEY_MAYA"))
    }

    @Test
    fun rejectsUnencodableCharactersOrUnknownWord() {
        val result = CustomWakeWordEncoder.encode("Hey Zebra", samplePieces)
        assertTrue(result is WakeWordEncodeResult.Invalid)
    }

    @Test
    fun emitsWarningForFourLetterPhrase() {
        val result = CustomWakeWordEncoder.encode("Nova", samplePieces)
        assertTrue(result is WakeWordEncodeResult.Success)
        val ok = result as WakeWordEncodeResult.Success
        assertEquals(listOf("▁NO", "VA"), ok.tokens)
        assertTrue(!ok.warning.isNullOrBlank())
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/alia/assistant/intent/LocalMusicResolverTest.kt',
    name: 'LocalMusicResolverTest.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary: 'JVM unit tests for offline MediaStore song matching, artist queries, fuzzy typos, close-tie clarification, and no-match safety.',
    content: `package com.alia.assistant.intent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalMusicResolverTest {

    private val library = listOf(
        MusicTrack(1L, "Kampala Rain", "Eddy Kenzo", "Roots", "content://media/external/audio/media/1", 210_000L),
        MusicTrack(2L, "Morning Star", "Sheebah", "Queen", "content://media/external/audio/media/2", 198_000L),
        MusicTrack(3L, "City Lights", "Azawi", "African Music", "content://media/external/audio/media/3", 205_000L),
        MusicTrack(4L, "City Nights", "Azawi", "African Music", "content://media/external/audio/media/4", 202_000L),
        MusicTrack(5L, "Sitya Loss", "Eddy Kenzo", "Sitya", "content://media/external/audio/media/5", 224_000L)
    )

    @Test
    fun exactTitlePlaysDirectly() {
        val res = LocalMusicResolver.resolve("Morning Star", library)
        assertTrue(res is MusicResolution.DirectPlay)
        val play = res as MusicResolution.DirectPlay
        assertEquals("Morning Star", play.track.title)
    }

    @Test
    fun fuzzyMisheardTitleStillMatches() {
        val res = LocalMusicResolver.resolve("Kampalla Rain", library)
        assertTrue(res is MusicResolution.DirectPlay || res is MusicResolution.NeedsClarification)
    }

    @Test
    fun artistWithMultipleSongsReturnsClarification() {
        val res = LocalMusicResolver.resolve("Eddy Kenzo", library)
        assertTrue(res is MusicResolution.NeedsClarification)
        val clar = res as MusicResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun closeTieAsksUserInsteadOfGuessing() {
        val res = LocalMusicResolver.resolve("City", library)
        assertTrue(res is MusicResolution.NeedsClarification)
        val clar = res as MusicResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun unknownSongReturnsNoMatch() {
        val res = LocalMusicResolver.resolve("Galactic Submarine", library)
        assertTrue(res is MusicResolution.NoMatch)
    }
}
`,
  },
];
