package com.alia.assistant.intent

import android.Manifest
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import com.alia.assistant.service.AliaServiceState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 100% offline intent matcher and device action executor.
 * Uses local string matching only—no cloud LLM, no Google Speech API.
 */
object LocalIntentMatcher {

    fun executeCommand(context: Context, rawTranscript: String): String {
        val cleaned = rawTranscript
            .trim()
            .replace(Regex("^(hey\\s+alia|alia)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .trim()
        val lower = cleaned.lowercase(Locale.getDefault())

        return when {
            lower.contains("turn on") && (lower.contains("flashlight") || lower.contains("torch")) -> {
                toggleFlashlight(context, true)
            }

            lower.contains("turn off") && (lower.contains("flashlight") || lower.contains("torch")) -> {
                toggleFlashlight(context, false)
            }

            lower.contains("what time") || lower == "time" || lower.contains("current time") -> {
                val formatted = SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date())
                "It is $formatted"
            }

            lower.startsWith("call ") -> {
                val contactQuery = cleaned.removeRange(0, 5).trim()
                handleCallContact(context, rawTranscript, contactQuery)
            }

            lower.contains("open whatsapp") -> launchPackage(context, "com.whatsapp", "WhatsApp")

            lower.contains("open youtube") -> launchPackage(context, "com.google.android.youtube", "YouTube")

            lower.contains("open camera") -> openCamera(context)

            lower.contains("alarm") -> handleSetAlarm(context, rawTranscript, lower)

            else -> "Heard \"$cleaned\" — try \"Turn on flashlight\", \"What time is it\", or \"Call Mom\"."
        }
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
            if (enable) "Flashlight turned on" else "Flashlight turned off"
        }.getOrElse {
            "Flashlight unavailable on this device"
        }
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
            return "Please allow Contacts & Phone access to call $nameQuery."
        }

        val phoneNumber = findContactPhoneNumber(context, nameQuery)
            ?: return "No contact found matching \"$nameQuery\"."

        val callIntent = Intent(Intent.ACTION_CALL).apply {
            data = Uri.parse("tel:$phoneNumber")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(callIntent)
        return "Calling $nameQuery ($phoneNumber)"
    }

    private fun findContactPhoneNumber(context: Context, nameQuery: String): String? {
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
            arrayOf("%$nameQuery%"),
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
            ?: return "$label is not installed on this phone."
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        return "Opening $label"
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

        val regex = Regex("""(\d{1,2})(?::(\d{2}))?\s*(am|pm)?""", RegexOption.IGNORE_CASE)
        val match = regex.find(lower)
        var hour = match?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 7
        val minute = match?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0
        val meridiem = match?.groupValues?.getOrNull(3)?.lowercase() ?: ""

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
            "Alarm set for $hour:$paddedMin"
        }.getOrElse {
            "Clock app unavailable to set alarm"
        }
    }
}
