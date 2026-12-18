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
import com.alia.assistant.service.AliaListeningService
import com.alia.assistant.service.AliaServiceState
import com.alia.assistant.service.ListeningPhase
import com.alia.assistant.ui.AliaColors
import com.alia.assistant.ui.AliaTheme
import com.alia.assistant.ui.BatterySetupScreen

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

private enum class AliaTab { ASSISTANT, COMMANDS, SETTINGS }

@Composable
private fun AliaAppRoot() {
    val context = LocalContext.current
    val serviceState by AliaServiceState.state.collectAsState()
    var activeTab by remember { mutableStateOf(AliaTab.ASSISTANT) }

    // Pending command held while asking just-in-time Contacts/Call or Exact Alarm permission
    var pendingCallCommand by remember { mutableStateOf<String?>(null) }
    var pendingAlarmCommand by remember { mutableStateOf<String?>(null) }
    val diagPrefs = remember { context.getSharedPreferences("alia_diag", Context.MODE_PRIVATE) }
    var lastCrashMessage by remember { mutableStateOf(diagPrefs.getString("last_crash", null)) }

    // First-open single permission check: ONLY ask RECORD_AUDIO upfront
    var hasMicPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        )
    }

    // Android 13+ notification permission launcher (requested softly after mic is granted)
    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ ->
        AliaListeningService.start(context)
    }

    // 1) First-open RECORD_AUDIO launcher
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

    // 2) Progressive Call permission launcher (ONLY when user says "Call Mom", etc.)
    val callPermissionsLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val allGranted = results[Manifest.permission.READ_CONTACTS] == true &&
            results[Manifest.permission.CALL_PHONE] == true
        val queued = pendingCallCommand
        pendingCallCommand = null
        if (allGranted && queued != null) {
            LocalIntentMatcher.executeCommand(context, queued)
        }
    }

    // Start foreground listening automatically if mic is already granted
    LaunchedEffect(hasMicPermission) {
        if (hasMicPermission && !serviceState.isServiceRunning && !serviceState.stoppedByNotificationSwipe) {
            AliaListeningService.start(context)
        }
    }

    // Intercept just-in-time permission requests raised by LocalIntentMatcher
    LaunchedEffect(serviceState.pendingPermissionPrompt) {
        when (val prompt = serviceState.pendingPermissionPrompt) {
            is AliaServiceState.PendingPermission.ContactsAndCall -> {
                pendingCallCommand = prompt.originalTranscript
            }
            is AliaServiceState.PendingPermission.ExactAlarm -> {
                pendingAlarmCommand = prompt.originalTranscript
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
                    onRestartService = { AliaListeningService.start(context) }
                )

                AliaTab.COMMANDS -> CommandsListScreen(
                    onRunTestPhrase = { phrase ->
                        activeTab = AliaTab.ASSISTANT
                        LocalIntentMatcher.executeCommand(context, phrase)
                    }
                )

                AliaTab.SETTINGS -> SettingsAndBatteryScreen(context = context)
            }

            // First-open single-permission modal (only RECORD_AUDIO)
            if (!hasMicPermission) {
                FirstOpenMicPermissionDialog(
                    onAllowClick = {
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                )
            }

            // Just-in-time Contacts + Call permission dialog (only triggered on "Call ...")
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
                                "No call logs or contacts ever leave your device."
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

            // Just-in-time Exact Alarm permission dialog (only triggered on "Set alarm for ...")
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
                        Text(
                            text = lastCrashMessage ?: "",
                            fontSize = 11.sp
                        )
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
    onRestartService: () -> Unit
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

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp, vertical = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Header status & offline note
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = "Alia",
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = AliaColors.TextPrimary
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = when {
                    !hasMicPermission -> "Microphone permission required to listen offline"
                    serviceState.stoppedByNotificationSwipe ->
                        "Listening stopped because notification was swiped away"
                    serviceState.phase == ListeningPhase.COMMAND_WINDOW ->
                        "Listening for command... (${serviceState.commandSecondsLeft}s)"
                    serviceState.isServiceRunning ->
                        "Say \"Alia\" or \"Hey Alia\" · 100% offline"
                    else -> "Standby · Tap Test Alia or Start Service"
                },
                fontSize = 14.sp,
                color = AliaColors.TextSecondary,
                textAlign = TextAlign.Center
            )
            if (hasMicPermission && serviceState.wakeEngineStatus.isNotBlank()) {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = serviceState.wakeEngineStatus,
                    fontSize = 12.sp,
                    color = if (serviceState.wakeEngineStatus.startsWith("Wake error")) {
                        Color(0xFFF87171)
                    } else {
                        AliaColors.VioletGlow.copy(alpha = 0.85f)
                    },
                    textAlign = TextAlign.Center
                )
            }
        }

        // Swipe-away explanation banner when user dismisses the foreground notification
        if (serviceState.stoppedByNotificationSwipe) {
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
                    text = "If you swipe away the \"Alia is listening...\" notification, Android stops background wake-word listening. Tap below to resume.",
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

        // Center big glowing violet microphone button
        val voiceScale = if (serviceState.phase == ListeningPhase.WAKE_LISTENING) {
            pulseScale + (serviceState.micLevel * 0.24f)
        } else {
            pulseScale
        }
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(220.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(200.dp)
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
                    .size(136.dp)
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
                    modifier = Modifier.size(52.dp)
                )
            }
        }

        // Below mic: Transcript ("What Alia heard") + Response + Test Alia button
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
                Text(
                    text = "What Alia heard",
                    fontSize = 12.sp,
                    color = AliaColors.TextSecondary
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = serviceState.lastHeardText.ifBlank { "Waiting for \"Alia\" or \"Hey Alia\"..." },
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
                Text("Test Alia (10s Command Window)", fontWeight = FontWeight.SemiBold)
            }

            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = "Alia uses ~2-5% battery per day · Chime + 10s listening window",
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
private fun CommandsListScreen(onRunTestPhrase: (String) -> Unit) {
    val commands = remember {
        listOf(
            "Lights on" to "Also works with light on, torch on, or flashlight on",
            "Lights off" to "Also works with light off, kill the light, or torch off",
            "What time is it" to "Speaks local phone time offline",
            "What day is today" to "Speaks today's day and date offline",
            "Battery level" to "Reads exact battery percentage & charging status",
            "Set timer for 5 minutes" to "Starts an offline countdown timer in Clock",
            "Volume up" to "Also works with louder, volume down, mute, or unmute",
            "What is 25 plus 17" to "Solves quick everyday math offline",
            "Call Mom" to "Also accepts phone, dial, or ring + contact name",
            "Open WhatsApp" to "Also opens YouTube, Camera, Messages, Calculator, Settings, Wi-Fi",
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
                text = "Say \"Alia\" or \"Hey Alia\", wait for the chime & glow, then speak naturally within 10 seconds.",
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

        // Siri-style Floating Listening Overlay card (Display over other apps)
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

        // Required offline privacy statement for Play Protect transparency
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
                text = "Alia works 100% offline. Your voice never leaves your phone. No internet permission.",
                fontSize = 13.sp,
                color = AliaColors.TextSecondary
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Chime + vibration cue · Offline voice reply · 10s max command window",
                fontSize = 12.sp,
                color = AliaColors.VioletGlow
            )
        }

        // 3-step Tecno / Infinix / Itel / Samsung Battery & Cleaner Checklist
        BatterySetupScreen(context = context)
    }
}
