package com.alia.assistant.ui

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
