package com.alia.assistant.service

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.alia.assistant.voice.AliaSettingsStore

/**
 * Restores background wake-word listening after phone reboot or APK update,
 * provided RECORD_AUDIO is granted and the user did not manually dismiss listening.
 */
class AliaBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED &&
            action != Intent.ACTION_MY_PACKAGE_REPLACED &&
            action != "android.intent.action.QUICKBOOT_POWERON"
        ) {
            return
        }

        val hasMic = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (hasMic && !AliaSettingsStore.wasStoppedByNotificationSwipe(context)) {
            AliaListeningService.start(context)
        }
    }
}
