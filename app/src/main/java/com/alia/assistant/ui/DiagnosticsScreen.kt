package com.alia.assistant.ui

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
import com.alia.assistant.voice.RecognitionEngineMode
import com.alia.assistant.voice.WakeSensitivityPreset
import java.util.Locale

@Composable
fun DiagnosticsScreen(
    context: Context,
    serviceState: AliaServiceState.State,
    onSensitivityChanged: () -> Unit,
    onResetCalibration: () -> Unit
) {
    var selectedPreset by remember { mutableStateOf(AliaSettingsStore.getSensitivityPreset(context)) }
    var customThreshold by remember { mutableStateOf(AliaSettingsStore.getCustomThreshold(context)) }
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
                text = "Live Audio Level (${(serviceState.micLevel * 100).toInt()}%) · Peak ${(serviceState.peakLevel * 100).toInt()}%",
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
                "${serviceState.wakeDetectionCount}${if (serviceState.lastWakeKeyword.isNotBlank()) " (${serviceState.lastWakeKeyword})" else ""}"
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

        // 2. Wake-Word Sensitivity Calibration Card
        DiagnosticCard(title = "Wake Sensitivity Calibration") {
            Text(
                text = "Choose a room profile for \"Hey Alia\" and solo \"Alia\". Higher threshold reduces false triggers.",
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
                    text = "Custom Threshold: ${String.format(Locale.US, "%.2f", customThreshold)}",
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
                        text = "${idx + 1}. ${cand.text}$confStr",
                        fontSize = 12.sp,
                        color = AliaColors.TextSecondary
                    )
                }
            }
        }

        // 5. Local Contact Aliases / Nicknames
        DiagnosticCard(title = "Contact Nicknames & Aliases") {
            Text(
                text = "Teach Alia locally (or say: \"When I say Chris, I mean Christopher\").",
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
                            text = "\"${item.spokenAlias}\" → ${item.targetContactName}",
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
                text = "Map misheard or custom names to any app (or say: \"When I say chats, open WhatsApp\").",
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
                            text = "\"${item.spokenAlias}\" → ${item.targetAppName}",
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
