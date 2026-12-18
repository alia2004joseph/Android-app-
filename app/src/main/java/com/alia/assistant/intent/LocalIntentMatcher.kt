package com.alia.assistant.intent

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
            .replace(Regex("^(hey\\s+alia|hi\\s+alia|ok\\s+alia|alia)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .trim()
        val lower = cleaned.lowercase(Locale.getDefault())

        if (lower.isBlank()) {
            return MatchOutcome("Yes, I am listening.", false)
        }

        // 1. Lights / Flashlight / Torch (includes Vosk phonetic safeguards like "lights of" / "light zone")
        val mentionsLight = Regex("""\b(light|lights|flashlight|flashlights|torch|lamp)\b""").containsMatchIn(lower) ||
            lower.contains("flash light")
        val wantsOn = Regex("""\b(turn on|switch on|put on|on|enable|open|need|shine)\b""").containsMatchIn(lower)
        val wantsOff = Regex("""\b(turn off|switch off|put off|shut off|off|disable|kill|close|stop)\b""").containsMatchIn(lower)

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
            return MatchOutcome("It is $formatted", true)
        }
        if (lower.contains("what day") || lower.contains("today's date") || lower.contains("what is the date") || lower.contains("what date") || lower == "date" || lower == "today") {
            val formatted = SimpleDateFormat("EEEE, MMMM d", Locale.getDefault()).format(Date())
            return MatchOutcome("Today is $formatted", true)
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
        if (Regex("""^(please\s+)?(call|dial|phone|ring)\s+""").containsMatchIn(lower)) {
            val contactQuery = cleaned
                .replace(Regex("^(please\\s+)?(call|dial|phone|ring)\\s+(my\\s+|the\\s+)?", RegexOption.IGNORE_CASE), "")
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
        if (Regex("""^(hi|hello|hey|good morning|good afternoon|good evening)\b""").containsMatchIn(lower)) {
            return MatchOutcome("Hi! Try \"Lights on\", \"Battery level\", \"Set timer for 5 minutes\", or \"Call Mom\".", true)
        }
        if (lower.contains("how are you")) return MatchOutcome("Running 100% offline and ready to help.", true)
        if (lower.contains("thank")) return MatchOutcome("You're welcome!", true)
        if (lower.contains("who are you") || lower.contains("what can you do") || lower == "help") {
            return MatchOutcome("I am your offline voice assistant. Ask for lights on or off, time, date, battery, timers, alarms, volume, math, calls, or apps.", true)
        }

        return MatchOutcome(
            "Heard \"$cleaned\" — try \"Lights on\", \"Battery level\", \"Set timer for 5 minutes\", or \"Call Mom\".",
            false
        )
    }

    private fun normalizeSpokenNumbers(input: String): String {
        val tokens = input.lowercase(Locale.getDefault()).split(Regex("\\s+"))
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
                if (charging) "Battery is at $pct percent and charging" else "Battery is at $pct percent"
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
        val match = Regex("""(\d+)\s*(hour|hours|hr|hrs|minute|minutes|min|mins|second|seconds|sec|secs)""", RegexOption.IGNORE_CASE)
            .find(withDigits)

        val (seconds, label) = if (match != null) {
            val qty = (match.groupValues[1].toIntOrNull() ?: 1).coerceAtLeast(1)
            val unit = match.groupValues[2].lowercase(Locale.getDefault())
            when {
                unit.startsWith("hour") || unit.startsWith("hr") -> qty * 3600 to "$qty hour${if (qty > 1) "s" else ""}"
                unit.startsWith("min") -> qty * 60 to "$qty minute${if (qty > 1) "s" else ""}"
                else -> qty to "$qty second${if (qty > 1) "s" else ""}"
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
            "Timer started for $label"
        }.getOrElse {
            "Clock app unavailable for timer"
        }
    }

    private fun trySolveOfflineMath(lower: String): String? {
        val expr = normalizeSpokenNumbers(lower)
            .replace(Regex("\\b(plus|add)\\b"), "+")
            .replace(Regex("\\b(minus|subtract)\\b"), "-")
            .replace(Regex("\\b(times|multiplied by|x)\\b"), "*")
            .replace(Regex("\\b(divided by|over)\\b"), "/")

        val match = Regex("""(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)""").find(expr) ?: return null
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
        return "The answer is $formatted"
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

    private fun launchCategory(context: Context, category: String, label: String): String {
        val intent = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, category).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            "Opening $label"
        }.getOrElse {
            "$label app not found"
        }
    }

    private fun launchAction(context: Context, action: String, label: String): String {
        val intent = Intent(action).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            "Opening $label"
        }.getOrElse {
            "$label unavailable"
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
        val match = Regex("""(\d{1,2}):(\d{2})\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\d{1,2})\s+(\d{2})\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\d{1,2})\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)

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
            "Alarm set for $hour:$paddedMin"
        }.getOrElse {
            "Clock app unavailable to set alarm"
        }
    }
}
