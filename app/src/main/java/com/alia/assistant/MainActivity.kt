package com.alia.assistant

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
                                                data = Uri.parse("package:${context.packageName}")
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
                                        data = Uri.parse("package:${context.packageName}")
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
        serviceState.isServiceRunning -> "Ready · Say \"$wakeLabel\""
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
                text = "${serviceState.activeEngineName} · 100% offline",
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
                                    else -> "${opt.phoneLabel} · ${opt.maskedNumber}"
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
                    text = serviceState.lastHeardText.ifBlank { "Waiting for \"$wakeLabel\"..." },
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
                                text = "${snap.currentArtist.ifBlank { "Phone Library" }} · ${if (snap.status == PlaybackStatus.PLAYING) "Playing" else "Paused"}",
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
                text = "Say \"$activeWakeLabel\" and speak naturally—pre-roll audio captures immediate speech.",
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
                        text = "\"$phrase\"",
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
                    "Enabled: Alia pops up a glowing violet listening bar over any app when you say \"Hey Alia\"."
                } else {
                    "Allow \"Display over other apps\" so Alia shows a glowing Siri-style listening bar over any screen."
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
                            Uri.parse("package:${context.packageName}")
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
