package com.alia.assistant.ui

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
                        data = Uri.parse("package:${context.packageName}")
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
            data = Uri.parse("package:${context.packageName}")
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
