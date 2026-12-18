import { AndroidProjectFile } from '../types/alia';

export const ANDROID_PROJECT_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/AndroidManifest.xml',
    name: 'AndroidManifest.xml',
    category: 'manifest',
    language: 'xml',
    summary:
      'Zero-INTERNET manifest (explicitly stripped via tools:node="remove"), progressive permissions, API 30+ <queries>, and foregroundServiceType="microphone".',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <!--
      PLAY PROTECT & PRIVACY GUARANTEE:
      Alia NEVER requests INTERNET permission. We explicitly remove it here
      with tools:node="remove" so no third-party library manifest merger can
      silently inject INTERNET into the final APK.
    -->
    <uses-permission
        android:name="android.permission.INTERNET"
        tools:node="remove" />

    <!-- Asked ONLY on first open with explanation: "Alia needs mic to listen for Hey Alia offline." -->
    <uses-permission android:name="android.permission.RECORD_AUDIO" />

    <!-- Required for background listening notification & Android 14+ mic foreground service -->
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />

    <!-- Optional Siri-style floating glow over other apps (granted in Settings when enabled) -->
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />

    <!-- Asked ONLY when user says "Call [contact]" -->
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="android.permission.CALL_PHONE" />

    <!-- Asked ONLY when user sets an alarm -->
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="com.android.alarm.permission.SET_ALARM" />

    <!-- Opened by Step 1 of Battery Setup screen (Unrestricted / Don't optimize) -->
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />

    <!-- Android 11+ (API 30) package visibility for launching everyday offline apps & shortcuts -->
    <queries>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
        <package android:name="com.google.android.youtube" />
        <intent>
            <action android:name="android.media.action.IMAGE_CAPTURE" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SET_ALARM" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SET_TIMER" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SHOW_ALARMS" />
        </intent>
        <intent>
            <action android:name="android.intent.action.DIAL" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_MESSAGING" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_CALCULATOR" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_GALLERY" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.APP_MUSIC" />
        </intent>
    </queries>

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="Alia"
        android:supportsRtl="true"
        android:theme="@style/Theme.Alia">

        <!-- Single Activity UI built in Jetpack Compose -->
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <!--
          Always-on wake-word Foreground Service.
          Uses START_STICKY, NO screen wakelock, and stops cleanly if notification is swiped away.
        -->
        <service
            android:name=".service.AliaListeningService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="microphone" />

    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/MainActivity.kt',
    name: 'MainActivity.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Single-Activity Jetpack Compose UI with obsidian purple theme, glowing mic orb, progressive one-by-one permissions, "Test Alia" trigger, Commands list, and Settings.',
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
                        "Listening..."
                    serviceState.isServiceRunning ->
                        "Say \\"Alia\\" or \\"Hey Alia\\" · 100% offline"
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
                    text = "If you swipe away the \\"Alia is listening...\\" notification, Android stops background wake-word listening. Tap below to resume.",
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
                    text = serviceState.lastHeardText.ifBlank { "Waiting for \\"Alia\\" or \\"Hey Alia\\"..." },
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
                Text("Test Alia", fontWeight = FontWeight.SemiBold)
            }

            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = "Alia uses ~2-5% battery per day · 100% offline",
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
                text = "Say \\"Alia\\" or \\"Hey Alia\\", wait for the chime & glow, then speak naturally.",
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
                text = "Chime + vibration cue · Offline voice reply · Acts immediately on speech",
                fontSize = 12.sp,
                color = AliaColors.VioletGlow
            )
        }

        // 3-step Tecno / Infinix / Itel / Samsung Battery & Cleaner Checklist
        BatterySetupScreen(context = context)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/service/AliaListeningService.kt',
    name: 'AliaListeningService.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'START_STICKY Foreground Service with permanent notification, swipe-away stop deleteIntent, zero screen wakelock, and zero-gap Sherpa-ONNX KWS -> Vosk command pipeline.',
    content: `package com.alia.assistant.service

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
 * Foreground service that keeps "Alia" / "Hey Alia" wake-word detection active even when the screen is off.
 *
 * BATTERY & PLAY PROTECT DESIGN:
 * - Uses START_STICKY so Android restarts the service if reclaimed under memory pressure.
 * - Does NOT acquire any screen wakelock—lets the phone sleep normally.
 * - Keeps ONE AudioRecord open across wake detection and command capture (zero-gap handoff).
 * - Runs offline Vosk recognition only when woken, acting immediately once the command is spoken.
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
        // Preload offline Vosk model in background so first wake command responds immediately
        serviceScope.launch(Dispatchers.IO) {
            voskRecognizer.preloadModel()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_BY_SWIPE -> {
                AliaServiceState.updateState {
                    it.copy(
                        isServiceRunning = false,
                        stoppedByNotificationSwipe = true,
                        phase = ListeningPhase.STOPPED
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
     * WAKE WORD HOOK ("Alia" / "Hey Alia"):
     * Plays a crisp 90ms chime + subtle vibration, pops up the Siri-style floating glow,
     * switches the already-open AudioRecord seamlessly into Vosk command capture (no mic reopen gap),
     * evaluates N-best hypotheses, executes the command immediately, speaks an offline reply,
     * and returns seamlessly to low-power wake standby.
     */
    fun onWakeWordDetected() {
        if (commandWindowJob?.isActive == true) return

        commandWindowJob = serviceScope.launch {
            wakeWordEngine.markCommandPending()
            wakeFeedbackHelper.playWakeChimeAndVibrate()

            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.COMMAND_WINDOW,
                    lastHeardText = "Listening...",
                    lastResponseText = ""
                )
            }
            updateNotificationText("Alia is listening...")
            siriOverlay.showListening(partialText = "Say a command...")

            val session = voskRecognizer.createSession { partial ->
                serviceScope.launch {
                    AliaServiceState.updateState { it.copy(lastHeardText = partial) }
                    siriOverlay.updateListening(partialText = partial)
                }
            }

            val candidates = if (session != null) {
                try {
                    wakeWordEngine.captureCommandWithOpenMic(session, chimeGuardMs = 130L)
                } finally {
                    session.close()
                }
            } else {
                wakeWordEngine.clearCommandPending()
                emptyList()
            }

            if (candidates.isNotEmpty()) {
                val (heard, reply) = LocalIntentMatcher.executeBestMatch(applicationContext, candidates)
                AliaServiceState.updateState {
                    it.copy(
                        lastHeardText = heard,
                        lastResponseText = reply
                    )
                }
                siriOverlay.showResult(heard, reply)
                wakeFeedbackHelper.speakOffline(reply)
            } else {
                wakeWordEngine.clearCommandPending()
                val fallbackMsg = "No command heard."
                AliaServiceState.updateState {
                    it.copy(
                        lastHeardText = "No command heard",
                        lastResponseText = fallbackMsg
                    )
                }
                siriOverlay.showResult("No command heard", fallbackMsg)
            }

            if (wakeWordEngine.isLoopActive()) {
                updateNotificationText("Alia is listening... Tap to open")
                AliaServiceState.updateState {
                    it.copy(
                        isServiceRunning = true,
                        phase = ListeningPhase.WAKE_LISTENING
                    )
                }
            } else if (!AliaServiceState.state.value.stoppedByNotificationSwipe) {
                startWakeWordLoop()
            }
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
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/WakeWordEngine.kt',
    name: 'WakeWordEngine.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      '100% open-source offline Sherpa-ONNX KeywordSpotter holding a single open AudioRecord seamlessly shared with Vosk command capture (zero mic reopen gap).',
    content: `package com.alia.assistant.voice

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
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Low-CPU, 100% offline wake-word + continuous mic pipeline backed by Sherpa-ONNX KWS.
 * Keeps ONE AudioRecord open across wake detection and Vosk command capture so the first
 * syllable of the user's command is never clipped by microphone teardown/reopen latency.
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
    private val isRunning = AtomicBoolean(false)
    private val commandPending = AtomicBoolean(false)
    private val sessionCounter = AtomicLong(0L)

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
    private var commandCompletion: CompletableDeferred<List<String>>? = null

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
                val chunkSamples = (sampleRate * 0.05).toInt() // 50ms low-latency frames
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

                val bufferBytes = maxOf(minBuf * 2, chunkSamples * 2 * 4)
                val rec = openAudioRecord(sampleRate, bufferBytes) ?: run {
                    onStatusChanged("Wake error: Microphone busy or unavailable")
                    return@launch
                }
                recorder = rec
                audioRecord = rec
                rec.startRecording()

                val activeStream = spotter.createStream()
                stream = activeStream
                val shortBuffer = ShortArray(chunkSamples)
                var frameCounter = 0

                onStatusChanged("Wake mic active · Say \\"Alia\\" or \\"Hey Alia\\"")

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

                        val cmdSession = activeCommandSession
                        if (cmdSession != null) {
                            val now = System.currentTimeMillis()
                            if (now >= commandGuardUntilMs) {
                                cmdSession.acceptAudio(shortBuffer, read)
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
                            activeStream.acceptWaveform(floatSamples, sampleRate)
                            while (spotter.isReady(activeStream)) {
                                spotter.decode(activeStream)
                                val detected = spotter.getResult(activeStream).keyword
                                if (detected.isNotBlank()) {
                                    spotter.reset(activeStream)
                                    commandPending.set(true)
                                    onAudioLevel(0f)
                                    onWakeWordTriggered()
                                    break
                                }
                            }
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Wake-word loop stopped: \${e.message}")
                onStatusChanged("Wake error: \${e.message ?: "Stopped"}")
            } finally {
                onAudioLevel(0f)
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

    /**
     * Captures the user's command on the ALREADY-OPEN AudioRecord when the wake loop is active,
     * eliminating mic reopen clipping. Falls back to standalone AudioRecord if wake loop isn't active.
     */
    suspend fun captureCommandWithOpenMic(
        session: VoskCommandRecognizer.CommandSession,
        chimeGuardMs: Long = 130L
    ): List<String> {
        if (isLoopActive()) {
            val deferred = CompletableDeferred<List<String>>()
            val now = System.currentTimeMillis()
            commandSessionStartMs = now
            commandGuardUntilMs = now + chimeGuardMs
            commandCompletion = deferred
            activeCommandSession = session

            val captured = withTimeoutOrNull(11_000L) {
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
    ): List<String> = withContext(Dispatchers.IO) {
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

        try {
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
            runCatching { rec.stop() }
            runCatching { rec.release() }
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
                Log.w(TAG, "Mic permission missing: \${e.message}")
                return null
            } catch (e: Exception) {
                Log.w(TAG, "AudioRecord source \$source failed: \${e.message}")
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
                "Sherpa-ONNX KWS assets not loaded (\${error.message}). Tap 'Test Alia' to test."
            )
            onStatusChanged("Wake error: \${error.message ?: "Offline model failed"}")
            null
        }
    }

    companion object {
        private const val TAG = "WakeWordEngine"
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/VoskCommandRecognizer.kt',
    name: 'VoskCommandRecognizer.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      '100% offline Vosk recognizer with preloaded model, N-best alternatives, pause-grace multi-word segment accumulation, and zero SpeechService mic reopen lag.',
    content: `package com.alia.assistant.voice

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
                Log.w(TAG, "Failed to init Vosk Recognizer: \${error.message}")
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
                    val combined = if (prefix.isNotBlank()) "\$prefix \$partial" else partial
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
                        candidates.add("\$prefixTop \$lastAlt".trim())
                    }
                    val suffixTop = segmentAltSets.drop(1).joinToString(" ") { it.first() }
                    for (firstAlt in segmentAltSets.first()) {
                        candidates.add("\$firstAlt \$suffixTop".trim())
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
                Log.w(TAG, "Vosk unpack skipped: \${exception.message}")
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
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/voice/WakeFeedbackHelper.kt',
    name: 'WakeFeedbackHelper.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Plays a soft 2-tone wake chime via AudioTrack, triggers a gentle 45ms vibration, and speaks offline replies via Android TextToSpeech.',
    content: `package com.alia.assistant.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale
import kotlin.math.PI
import kotlin.math.sin

class WakeFeedbackHelper(private val context: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tts: TextToSpeech? = null
    @Volatile
    private var ttsReady = false

    init {
        runCatching {
            tts = TextToSpeech(context) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    runCatching {
                        tts?.language = Locale.getDefault()
                        ttsReady = true
                    }
                }
            }
        }
    }

    fun playWakeChimeAndVibrate() {
        vibrateBriefly()
        scope.launch {
            playSoftAscendingChime()
        }
    }

    fun speakOffline(text: String) {
        if (!ttsReady || text.isBlank()) return
        runCatching {
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "alia_reply")
        }
    }

    private fun vibrateBriefly() {
        runCatching {
            val effect = VibrationEffect.createOneShot(35L, VibrationEffect.DEFAULT_AMPLITUDE)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val mgr = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                mgr.defaultVibrator.vibrate(effect)
            } else {
                val vibrator = context.getSystemService(Vibrator::class.java)
                vibrator?.vibrate(effect)
            }
        }
    }

    private suspend fun playSoftAscendingChime() {
        runCatching {
            val sampleRate = 22050
            val totalSamples = (sampleRate * 0.09).toInt() // Crisp 90ms chime so it never overlaps speech
            val buffer = ShortArray(totalSamples)

            val freq = 880.0 // Crisp A5 chime
            for (i in 0 until totalSamples) {
                val env = sin(PI * i / totalSamples)
                val wave = sin(2.0 * PI * freq * i / sampleRate)
                buffer[i] = (wave * env * 0.22 * Short.MAX_VALUE).toInt().toShort()
            }

            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(buffer.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()

            track.write(buffer, 0, buffer.size)
            track.play()
            delay(110L)
            track.stop()
            track.release()
        }
    }

    fun release() {
        scope.cancel()
        runCatching {
            tts?.stop()
            tts?.shutdown()
        }
        tts = null
        ttsReady = false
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
      'Floating Siri-style glowing violet listening pill displayed over any app via WindowManager when Display over other apps is enabled.',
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

/**
 * Displays a sleek, glowing violet listening pill over any app when "Hey Alia"
 * is detected (if the user enabled "Display over other apps" in Settings).
 */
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
            mainHandler.postDelayed(autoDismissRunnable, 2200L)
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
    path: 'app/src/main/java/com/alia/assistant/intent/LocalIntentMatcher.kt',
    name: 'LocalIntentMatcher.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Deterministic 100% offline command parser & Android executor (Flashlight, Time, Call Contact, WhatsApp/YouTube/Camera, Exact Alarm) with progressive permission checks.',
    content: `package com.alia.assistant.intent

import android.Manifest
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.alia.assistant.service.AliaServiceState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 100% offline intent matcher and everyday device action executor.
 * Understands natural everyday phrasing (e.g., "lights on", "lights off", "battery",
 * "set timer for 5 minutes", "volume up", "what is 25 plus 17", "call mom")
 * with zero cloud APIs or network calls.
 */
object LocalIntentMatcher {

    @Volatile
    private var torchEnabledState = false

    private val numberWords = mapOf(
        "zero" to 0,
        "one" to 1,
        "two" to 2,
        "three" to 3,
        "four" to 4,
        "five" to 5,
        "six" to 6,
        "seven" to 7,
        "eight" to 8,
        "nine" to 9,
        "ten" to 10,
        "eleven" to 11,
        "twelve" to 12,
        "thirteen" to 13,
        "fourteen" to 14,
        "fifteen" to 15,
        "sixteen" to 16,
        "seventeen" to 17,
        "eighteen" to 18,
        "nineteen" to 19,
        "twenty" to 20,
        "thirty" to 30,
        "forty" to 40,
        "fifty" to 50,
        "sixty" to 60,
        "seventy" to 70,
        "eighty" to 80,
        "ninety" to 90
    )

    private data class MatchOutcome(val reply: String, val matchedAction: Boolean)

    fun executeBestMatch(context: Context, candidates: List<String>): Pair<String, String> {
        val distinct = candidates.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        if (distinct.isEmpty()) return "" to "Yes, I am listening."

        var fallbackOutcome: MatchOutcome? = null
        for (candidate in distinct) {
            val outcome = matchInternal(context, candidate)
            if (outcome.matchedAction) {
                return candidate to outcome.reply
            }
            if (fallbackOutcome == null) fallbackOutcome = outcome
        }
        val first = distinct.first()
        return first to (fallbackOutcome?.reply ?: matchInternal(context, first).reply)
    }

    fun executeCommand(context: Context, rawTranscript: String): String {
        return matchInternal(context, rawTranscript).reply
    }

    private fun matchInternal(context: Context, rawTranscript: String): MatchOutcome {
        val cleaned = rawTranscript
            .trim()
            .replace(Regex("^(hey\\\\s+alia|hi\\\\s+alia|ok\\\\s+alia|alia)[,\\\\s]*", RegexOption.IGNORE_CASE), "")
            .trim()
        val lower = cleaned.lowercase(Locale.getDefault())

        if (lower.isBlank()) {
            return MatchOutcome("Yes, I am listening.", false)
        }

        // 1. Lights / Flashlight / Torch (includes Vosk phonetic safeguards like "lights of" / "light zone")
        val mentionsLight = Regex("""\\b(light|lights|flashlight|flashlights|torch|lamp)\\b""").containsMatchIn(lower) ||
            lower.contains("flash light")
        val wantsOn = Regex("""\\b(turn on|switch on|put on|on|enable|open|need|shine)\\b""").containsMatchIn(lower)
        val wantsOff = Regex("""\\b(turn off|switch off|put off|shut off|off|disable|kill|close|stop)\\b""").containsMatchIn(lower)

        if (
            (mentionsLight && wantsOff) ||
            lower.contains("lights off") ||
            lower.contains("light off") ||
            lower.contains("lights of") ||
            lower.contains("light of") ||
            lower.contains("torch off") ||
            lower.contains("turn it off")
        ) {
            return MatchOutcome(toggleFlashlight(context, false), true)
        }
        if (
            (mentionsLight && wantsOn) ||
            lower.contains("lights on") ||
            lower.contains("light on") ||
            lower.contains("light zone") ||
            lower.contains("torch on") ||
            lower.contains("turn it on") ||
            lower.contains("dark here") ||
            lower.contains("dark in here") ||
            lower.contains("can't see")
        ) {
            return MatchOutcome(toggleFlashlight(context, true), true)
        }
        if (lower == "flashlight" || lower == "torch" || lower == "light" || lower == "lights") {
            return MatchOutcome(toggleFlashlight(context, !torchEnabledState), true)
        }

        // 2. Time & Date
        if (lower.contains("what time") || lower == "time" || lower.contains("current time") || lower.contains("tell me the time") || lower.contains("what's the time")) {
            val formatted = SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date())
            return MatchOutcome("It is \$formatted", true)
        }
        if (lower.contains("what day") || lower.contains("today's date") || lower.contains("what is the date") || lower.contains("what date") || lower == "date" || lower == "today") {
            val formatted = SimpleDateFormat("EEEE, MMMM d", Locale.getDefault()).format(Date())
            return MatchOutcome("Today is \$formatted", true)
        }

        // 3. Battery status (offline)
        if (lower.contains("battery") || lower.contains("charge left") || lower.contains("power left") || lower.contains("charging")) {
            return MatchOutcome(readBatteryStatus(context), true)
        }

        // 4. Volume & Mute controls
        if (lower.contains("unmute") || lower.contains("sound on")) {
            return MatchOutcome(adjustMediaVolume(context, AudioManager.ADJUST_UNMUTE, "Media volume unmuted"), true)
        }
        if (lower.contains("mute") || lower.contains("silent") || lower.contains("quiet mode")) {
            return MatchOutcome(adjustMediaVolume(context, AudioManager.ADJUST_MUTE, "Media volume muted"), true)
        }
        if (lower.contains("volume up") || lower.contains("louder") || lower.contains("increase volume") || lower.contains("turn up") || lower.contains("raise volume")) {
            return MatchOutcome(adjustMediaVolume(context, AudioManager.ADJUST_RAISE, "Volume turned up"), true)
        }
        if (lower.contains("volume down") || lower.contains("quieter") || lower.contains("softer") || lower.contains("decrease volume") || lower.contains("lower volume") || lower.contains("turn down")) {
            return MatchOutcome(adjustMediaVolume(context, AudioManager.ADJUST_LOWER, "Volume turned down"), true)
        }

        // 5. Timers
        if (lower.contains("timer") || lower.contains("countdown") || lower.contains("remind me in")) {
            return MatchOutcome(handleSetTimer(context, lower), true)
        }

        // 6. Phone calls
        if (Regex("""^(please\\s+)?(call|dial|phone|ring)\\s+""").containsMatchIn(lower)) {
            val contactQuery = cleaned
                .replace(Regex("^(please\\\\s+)?(call|dial|phone|ring)\\\\s+(my\\\\s+|the\\\\s+)?", RegexOption.IGNORE_CASE), "")
                .trim()
            return MatchOutcome(handleCallContact(context, rawTranscript, contactQuery), true)
        }

        // 7. Alarms
        if (lower.contains("alarm") || lower.contains("wake me")) {
            return MatchOutcome(handleSetAlarm(context, rawTranscript, lower), true)
        }

        // 8. Apps & Quick System Shortcuts
        if (lower.contains("whatsapp")) return MatchOutcome(launchPackage(context, "com.whatsapp", "WhatsApp"), true)
        if (lower.contains("youtube")) return MatchOutcome(launchPackage(context, "com.google.android.youtube", "YouTube"), true)
        if (lower.contains("camera") || lower.contains("take a photo") || lower.contains("selfie")) return MatchOutcome(openCamera(context), true)
        if (lower.contains("message") || lower.contains("sms") || lower.contains("texts")) {
            return MatchOutcome(launchCategory(context, Intent.CATEGORY_APP_MESSAGING, "Messages"), true)
        }
        if (lower.contains("calculator")) {
            return MatchOutcome(launchCategory(context, Intent.CATEGORY_APP_CALCULATOR, "Calculator"), true)
        }
        if (lower.contains("gallery") || lower.contains("photos")) {
            return MatchOutcome(launchCategory(context, Intent.CATEGORY_APP_GALLERY, "Gallery"), true)
        }
        if (lower.contains("music")) {
            return MatchOutcome(launchCategory(context, Intent.CATEGORY_APP_MUSIC, "Music"), true)
        }
        if (lower.contains("wifi") || lower.contains("wi-fi")) {
            return MatchOutcome(launchAction(context, Settings.ACTION_WIFI_SETTINGS, "Wi-Fi Settings"), true)
        }
        if (lower.contains("bluetooth")) {
            return MatchOutcome(launchAction(context, Settings.ACTION_BLUETOOTH_SETTINGS, "Bluetooth Settings"), true)
        }
        if (lower.contains("settings")) {
            return MatchOutcome(launchAction(context, Settings.ACTION_SETTINGS, "Settings"), true)
        }
        if (lower.contains("clock")) {
            return MatchOutcome(launchAction(context, AlarmClock.ACTION_SHOW_ALARMS, "Clock"), true)
        }
        if (lower == "phone" || lower.contains("open phone") || lower.contains("dialer")) {
            return MatchOutcome(launchAction(context, Intent.ACTION_DIAL, "Phone"), true)
        }

        // 9. Quick offline math
        trySolveOfflineMath(lower)?.let { return MatchOutcome(it, true) }

        // 10. Friendly everyday conversational replies
        if (Regex("""^(hi|hello|hey|good morning|good afternoon|good evening)\\b""").containsMatchIn(lower)) {
            return MatchOutcome("Hi! Try \\"Lights on\\", \\"Battery level\\", \\"Set timer for 5 minutes\\", or \\"Call Mom\\".", true)
        }
        if (lower.contains("how are you")) return MatchOutcome("Running 100% offline and ready to help.", true)
        if (lower.contains("thank")) return MatchOutcome("You're welcome!", true)
        if (lower.contains("who are you") || lower.contains("what can you do") || lower == "help") {
            return MatchOutcome("I am your offline voice assistant. Ask for lights on or off, time, date, battery, timers, alarms, volume, math, calls, or apps.", true)
        }

        return MatchOutcome(
            "Heard \\"\$cleaned\\" — try \\"Lights on\\", \\"Battery level\\", \\"Set timer for 5 minutes\\", or \\"Call Mom\\".",
            false
        )
    }

    private fun normalizeSpokenNumbers(input: String): String {
        val tokens = input.lowercase(Locale.getDefault()).split(Regex("\\\\s+"))
        val out = mutableListOf<String>()
        var i = 0
        while (i < tokens.size) {
            val t = tokens[i]
            val num = numberWords[t]
            if (num != null) {
                var value = num
                if (value >= 20 && i + 1 < tokens.size) {
                    val next = numberWords[tokens[i + 1]]
                    if (next != null && next in 1..9) {
                        value += next
                        i++
                    }
                }
                out.add(value.toString())
            } else {
                out.add(t)
            }
            i++
        }
        return out.joinToString(" ")
    }

    private fun toggleFlashlight(context: Context, enable: Boolean): String {
        val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        return runCatching {
            val backCameraId = cameraManager.cameraIdList.firstOrNull { id ->
                val chars = cameraManager.getCameraCharacteristics(id)
                chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
                    chars.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
            } ?: cameraManager.cameraIdList.first()

            cameraManager.setTorchMode(backCameraId, enable)
            torchEnabledState = enable
            if (enable) "Lights turned on" else "Lights turned off"
        }.getOrElse {
            "Flashlight unavailable on this device"
        }
    }

    private fun readBatteryStatus(context: Context): String {
        return runCatching {
            val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL
            if (pct in 0..100) {
                if (charging) "Battery is at \$pct percent and charging" else "Battery is at \$pct percent"
            } else {
                "Battery level unavailable"
            }
        }.getOrElse { "Battery level unavailable" }
    }

    private fun adjustMediaVolume(context: Context, direction: Int, reply: String): String {
        return runCatching {
            val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
            reply
        }.getOrElse { "Unable to adjust volume" }
    }

    private fun handleSetTimer(context: Context, lower: String): String {
        val withDigits = normalizeSpokenNumbers(lower)
        val match = Regex("""(\\d+)\\s*(hour|hours|hr|hrs|minute|minutes|min|mins|second|seconds|sec|secs)""", RegexOption.IGNORE_CASE)
            .find(withDigits)

        val (seconds, label) = if (match != null) {
            val qty = (match.groupValues[1].toIntOrNull() ?: 1).coerceAtLeast(1)
            val unit = match.groupValues[2].lowercase(Locale.getDefault())
            when {
                unit.startsWith("hour") || unit.startsWith("hr") -> qty * 3600 to "\$qty hour\${if (qty > 1) "s" else ""}"
                unit.startsWith("min") -> qty * 60 to "\$qty minute\${if (qty > 1) "s" else ""}"
                else -> qty to "\$qty second\${if (qty > 1) "s" else ""}"
            }
        } else if (lower.contains("half a minute")) {
            30 to "30 seconds"
        } else {
            60 to "1 minute"
        }

        val timerIntent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
            putExtra(AlarmClock.EXTRA_LENGTH, seconds)
            putExtra(AlarmClock.EXTRA_MESSAGE, "Alia Timer")
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(timerIntent)
            "Timer started for \$label"
        }.getOrElse {
            "Clock app unavailable for timer"
        }
    }

    private fun trySolveOfflineMath(lower: String): String? {
        val expr = normalizeSpokenNumbers(lower)
            .replace(Regex("\\\\b(plus|add)\\\\b"), "+")
            .replace(Regex("\\\\b(minus|subtract)\\\\b"), "-")
            .replace(Regex("\\\\b(times|multiplied by|x)\\\\b"), "*")
            .replace(Regex("\\\\b(divided by|over)\\\\b"), "/")

        val match = Regex("""(-?\\d+(?:\\.\\d+)?)\\s*([+\\-*/])\\s*(-?\\d+(?:\\.\\d+)?)""").find(expr) ?: return null
        val a = match.groupValues[1].toDoubleOrNull() ?: return null
        val op = match.groupValues[2]
        val b = match.groupValues[3].toDoubleOrNull() ?: return null

        val result = when (op) {
            "+" -> a + b
            "-" -> a - b
            "*" -> a * b
            "/" -> if (b == 0.0) return "Cannot divide by zero" else a / b
            else -> return null
        }

        val formatted = if (result % 1.0 == 0.0) {
            result.toLong().toString()
        } else {
            String.format(Locale.US, "%.2f", result).trimEnd('0').trimEnd('.')
        }
        return "The answer is \$formatted"
    }

    private fun handleCallContact(context: Context, original: String, nameQuery: String): String {
        val hasContacts = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
        val hasCall = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED

        // Ask Contacts + Phone ONLY when user actually says "Call [name]"
        if (!hasContacts || !hasCall) {
            AliaServiceState.requestContactsAndCallPermission(original)
            return "Please allow Contacts & Phone access to call \$nameQuery."
        }

        val phoneNumber = findContactPhoneNumber(context, nameQuery)
            ?: return "No contact found matching \\"\$nameQuery\\"."

        val callIntent = Intent(Intent.ACTION_CALL).apply {
            data = Uri.parse("tel:\$phoneNumber")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(callIntent)
        return "Calling \$nameQuery (\$phoneNumber)"
    }

    private fun findContactPhoneNumber(context: Context, nameQuery: String): String? {
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            "\${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
            arrayOf("%\$nameQuery%"),
            null
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                return cursor.getString(1)
            }
        }
        return null
    }

    private fun launchPackage(context: Context, pkg: String, label: String): String {
        val intent = context.packageManager.getLaunchIntentForPackage(pkg)
            ?: return "\$label is not installed on this phone."
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        return "Opening \$label"
    }

    private fun launchCategory(context: Context, category: String, label: String): String {
        val intent = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, category).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            "Opening \$label"
        }.getOrElse {
            "\$label app not found"
        }
    }

    private fun launchAction(context: Context, action: String, label: String): String {
        val intent = Intent(action).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            "Opening \$label"
        }.getOrElse {
            "\$label unavailable"
        }
    }

    private fun openCamera(context: Context): String {
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            "Opening Camera"
        }.getOrElse {
            "No camera app found"
        }
    }

    private fun handleSetAlarm(context: Context, original: String, lower: String): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            if (!alarmManager.canScheduleExactAlarms()) {
                AliaServiceState.requestExactAlarmPermission(original)
                return "Please allow exact alarms to set your alarm."
            }
        }

        val withDigits = normalizeSpokenNumbers(lower)
        val match = Regex("""(\\d{1,2}):(\\d{2})\\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\\d{1,2})\\s+(\\d{2})\\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\\d{1,2})\\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)

        var hour = match?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 7
        val hasMin = (match?.groupValues?.size ?: 0) >= 4 && match?.groupValues?.getOrNull(2)?.all { it.isDigit() } == true
        val minute = if (hasMin) (match?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0) else 0
        val meridiemRaw = if (hasMin) match?.groupValues?.getOrNull(3) else match?.groupValues?.getOrNull(2)
        val meridiem = meridiemRaw?.lowercase(Locale.getDefault()) ?: ""

        if (meridiem == "pm" && hour < 12) hour += 12
        if (meridiem == "am" && hour == 12) hour = 0

        val alarmIntent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
            putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
            putExtra(AlarmClock.EXTRA_MESSAGE, "Alia Offline Alarm")
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        return runCatching {
            context.startActivity(alarmIntent)
            val paddedMin = minute.toString().padStart(2, '0')
            "Alarm set for \$hour:\$paddedMin"
        }.getOrElse {
            "Clock app unavailable to set alarm"
        }
    }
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

/**
 * Prevents aggressive OEM task killers (Tecno, Infinix, Itel, Samsung, Phone Master,
 * HiOS Cleaner) from terminating AliaListeningService overnight.
 */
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
            description = "For Phone Master / HiOS Cleaner: Add Alia to Whitelist / Don't clean, otherwise it will kill Alia at 2am",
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
    path: 'app/build.gradle.kts',
    name: 'app/build.gradle.kts',
    category: 'gradle',
    language: 'gradle',
    summary:
      'Android 8.0+ (API 26) config with Compose BOM, Sherpa-ONNX offline KWS AAR, Vosk offline SDK, and release keystore signing.',
    content: `import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreProps = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "com.alia.assistant"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.alia.assistant"
        minSdk = 26 // Android 8.0 Oreo+ for broad Tecno, Infinix, Itel, and Samsung support
        targetSdk = 34
        val ciRun = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()
        versionCode = ciRun ?: 1
        versionName = if (ciRun != null) "1.0.\$ciRun" else "1.0.0"
    }

    signingConfigs {
        create("release") {
            if (keystoreProps.containsKey("storeFile")) {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (keystoreProps.containsKey("storeFile")) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    buildFeatures {
        compose = true
    }

    androidResources {
        noCompress += listOf("onnx", "model", "bpe")
    }

    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.14"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.06.00")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    // 100% open-source offline Sherpa-ONNX KWS AAR (placed in app/libs/ by CI or locally)
    implementation(files("libs/sherpa-onnx-2.0.4.aar"))

    // 100% offline Vosk speech recognizer for the 10-second command window
    implementation("com.alphacephei:vosk-android:0.3.47")
}
`,
  },
  {
    path: 'app/src/main/res/values/themes.xml',
    name: 'themes.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Dark obsidian Material theme referenced by AndroidManifest.xml (@style/Theme.Alia).',
    content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.Alia" parent="android:Theme.Material.NoActionBar">
        <item name="android:statusBarColor">#0E091A</item>
        <item name="android:navigationBarColor">#171128</item>
    </style>
</resources>
`,
  },
  {
    path: 'app/src/main/res/values/colors.xml',
    name: 'colors.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Launcher icon obsidian purple background color.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#171128</color>
</resources>
`,
  },
  {
    path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
    name: 'ic_launcher_foreground.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Vector microphone launcher foreground icon for API 26+.',
    content: `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#A78BFA"
        android:pathData="M54,32c-4.42,0 -8,3.58 -8,8v14c0,4.42 3.58,8 8,8s8,-3.58 8,-8V40c0,-4.42 -3.58,-8 -8,-8z" />
    <path
        android:fillColor="#F3F0FF"
        android:pathData="M67,54c0,7.18 -5.82,13 -13,13s-13,-5.82 -13,-13h-4c0,8.72 6.56,15.91 15,16.89V78h4v-7.11c8.44,-0.98 15,-8.17 15,-16.89h-4z" />
</vector>
`,
  },
  {
    path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    name: 'ic_launcher.xml',
    category: 'manifest',
    language: 'xml',
    summary: 'Adaptive launcher icon definition (API 26+).',
    content: `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`,
  },
  {
    path: 'gradle/wrapper/gradle-wrapper.properties',
    name: 'gradle-wrapper.properties',
    category: 'gradle',
    language: 'properties',
    summary: 'Pins Gradle 8.7 for Android Studio and GitHub Actions.',
    content: `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`,
  },
  {
    path: '.github/workflows/build-apk.yml',
    name: 'build-apk.yml',
    category: 'gradle',
    language: 'properties',
    summary: 'GitHub Actions workflow that auto-downloads Sherpa-ONNX KWS + Vosk offline models and builds the Android APK with zero API keys.',
    content: `name: Build Alia Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: write

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Cache Android Debug Keystore (Consistent App Updates)
        uses: actions/cache@v4
        with:
          path: ~/.android/debug.keystore
          key: alia-debug-keystore-v1

      - name: Ensure Consistent Debug Keystore
        run: |
          mkdir -p ~/.android
          if [ ! -f ~/.android/debug.keystore ]; then
            keytool -genkeypair -v -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
          fi

      - name: Download Sherpa-ONNX AAR & Offline Voice Models
        run: |
          set -e
          mkdir -p app/libs app/src/main/assets
          curl -fsSL -o app/libs/sherpa-onnx-2.0.4.aar "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-2.0.4.aar"

          curl -fsSL -o kws-model.tar.bz2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2"
          python3 -c "import tarfile; tarfile.open('kws-model.tar.bz2','r:bz2').extractall('app/src/main/assets/')"
          rm -rf kws-model.tar.bz2 app/src/main/assets/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01/test_wavs

          python3 -m pip install --quiet sentencepiece
          python3 -c "import sentencepiece as spm; model_dir='app/src/main/assets/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01'; sp=spm.SentencePieceProcessor(model_file=f'{model_dir}/bpe.model'); sym={l.split()[0] for l in open(f'{model_dir}/tokens.txt', encoding='utf-8') if l.strip()} - {'<blk>','<sos/eos>','<unk>'}; hey_phrases=['HEY ALIA','HEY ALIYAH','HEY AALIYAH','HEY ALEA','HEY ALYA','HEY ELIA','HEY LIA','HEY LEA','HI ALIA','OK ALIA','HEY ALINA']; hey_manual=['▁HE Y ▁A L IA','▁HE Y ▁A L I A','▁HE Y ▁A LI Y A','▁HE Y ▁A LE A']; solo_phrases=['ALIA','ALIYAH','AALIYAH','ALEA','ALYA','ELIA']; solo_manual=['▁A L IA','▁A L I A','▁A LI Y A','▁A LE A']; lines=[]; seen=set(); [lines.append(' '.join(seq)+' :2.0 #0.08 @HEY_ALIA') or seen.add((' '.join(seq), '@HEY_ALIA')) for seq in ([sp.encode(p, out_type=str) for p in hey_phrases]+[m.split() for m in hey_manual]) if seq and all(t in sym for t in seq) and (' '.join(seq), '@HEY_ALIA') not in seen]; [lines.append(' '.join(seq)+' :1.8 #0.12 @ALIA') or seen.add((' '.join(seq), '@ALIA')) for seq in ([sp.encode(p, out_type=str) for p in solo_phrases]+[m.split() for m in solo_manual]) if seq and all(t in sym for t in seq) and (' '.join(seq), '@ALIA') not in seen]; assert lines, 'No valid Alia keyword lines!'; out='\\n'.join(lines)+'\\n'; open(f'{model_dir}/keywords.txt','w',encoding='utf-8').write(out); print(out)"

          curl -fsSL -o vosk-model.zip "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip"
          unzip -q vosk-model.zip -d vosk-tmp
          rm -rf app/src/main/assets/model-en-us
          mv vosk-tmp/vosk-model-small-en-us-0.15 app/src/main/assets/model-en-us
          echo "alia-vosk-small-en-us-0.15" > app/src/main/assets/model-en-us/uuid
          rm -rf vosk-model.zip vosk-tmp

      - name: Setup Gradle 8.7
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'

      - name: Build Debug APK
        run: |
          set -o pipefail
          gradle assembleDebug --stacktrace --no-daemon 2>&1 | tee build.log || {
            grep -E "^e: |FAILURE:|What went wrong|Caused by:|Execution failed" -A 3 build.log | head -n 40 | while IFS= read -r line; do
              echo "::error::$line"
            done
            exit 1
          }

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: alia-android-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          compression-level: 0

      - name: Publish Direct APK Download (No ZIP)
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          cp app/build/outputs/apk/debug/app-debug.apk Alia-Offline-Assistant.apk
          if ! gh release view latest >/dev/null 2>&1; then
            gh release create latest Alia-Offline-Assistant.apk --title "Alia Offline Assistant APK" --notes "Tap Alia-Offline-Assistant.apk below to install directly on Android (no ZIP extraction needed)."
          else
            gh release upload latest Alia-Offline-Assistant.apk --clobber
          fi
`,
  },
  {
    path: 'gradle.properties',
    name: 'gradle.properties',
    category: 'gradle',
    language: 'properties',
    summary: 'Enables AndroidX (required by Jetpack Compose and Core KTX) and configures Gradle JVM memory.',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.enableJetifier=true
kotlin.code.style=official
`,
  },
  {
    path: 'build.gradle.kts',
    name: 'build.gradle.kts (Root)',
    category: 'gradle',
    language: 'gradle',
    summary: 'Top-level Gradle build configuration.',
    content: `plugins {
    id("com.android.application") version "8.5.0" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`,
  },
  {
    path: 'settings.gradle.kts',
    name: 'settings.gradle.kts',
    category: 'gradle',
    language: 'gradle',
    summary: 'Gradle repositories including Maven Central for Vosk and AndroidX.',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "AliaOfflineAssistant"
include(":app")
`,
  },
  {
    path: 'app/proguard-rules.pro',
    name: 'proguard-rules.pro',
    category: 'gradle',
    language: 'properties',
    summary: 'Keep rules for Sherpa-ONNX JNI and Vosk offline recognizer in release builds.',
    content: `-keep class com.k2fsa.sherpa.onnx.** { *; }
-keep class org.vosk.** { *; }
-keep class com.sun.jna.** { *; }
`,
  },
  {
    path: 'keystore.properties.example',
    name: 'keystore.properties.example',
    category: 'gradle',
    language: 'properties',
    summary: 'Release signing template to sign Alia cleanly for Play Protect.',
    content: `# Copy to keystore.properties to build signed release APKs for Play Protect
storeFile=alia-release.jks
storePassword=CHANGE_ME
keyAlias=alia
keyPassword=CHANGE_ME
`,
  },
  {
    path: 'README.md',
    name: 'README.md',
    category: 'docs',
    language: 'markdown',
    summary: 'Zero-account build guide using Sherpa-ONNX KWS + Vosk offline models.',
    content: `# Alia — 100% Offline Android Voice Assistant

## Architecture Highlights
- **Zero INTERNET permission**: \`AndroidManifest.xml\` explicitly removes \`android.permission.INTERNET\` via \`tools:node="remove"\`.
- **Zero Accounts or API Keys**: Uses open-source **Sherpa-ONNX Keyword Spotting** (3.3M Zipformer) for \`"Hey Alia"\` and **Vosk** for the 10-second offline command window.
- **Two-Stage Low Battery Pipeline**:
  1. \`AliaListeningService\` (\`START_STICKY\`, \`foregroundServiceType="microphone"\`, zero screen wakelocks) runs \`WakeWordEngine\` continuously.
  2. When \`onWakeWordDetected()\` fires, Alia plays a soft wake chime + vibration, shows a Siri-style floating glow over any app, opens \`VoskCommandRecognizer\` for up to **10 seconds** (closing immediately once you speak), speaks an offline reply, and returns to sleep.
- **Progressive One-by-One Permissions**:
  - First launch requests **only** \`RECORD_AUDIO\`.
  - \`READ_CONTACTS\` + \`CALL_PHONE\` are requested only when saying \`"Call [contact]"\`.
  - \`SCHEDULE_EXACT_ALARM\` is requested only when setting an alarm.

## Building an APK
1. **Easiest (GitHub Actions)**: Push to GitHub and open the **Actions** tab—the workflow automatically downloads \`sherpa-onnx-2.0.4.aar\`, the 3.3M English KWS model (with \`HEY ALIA\` tokenized), and \`vosk-model-small-en-us-0.15\`, then outputs \`alia-android-apk\`.
2. **Release Signing for Play Protect**: Copy \`keystore.properties.example\` to \`keystore.properties\` and generate a release keystore (\`keytool -genkeypair ...\`) to build a signed release APK.
`,
  },
];
