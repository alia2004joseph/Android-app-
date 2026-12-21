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
import android.provider.MediaStore
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.alia.assistant.service.AliaServiceState
import com.alia.assistant.voice.AliaSettingsStore
import com.alia.assistant.voice.RecognitionCandidate
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class VolumeAction { UP, DOWN, MUTE, UNMUTE }

enum class AppTarget(val displayName: String) {
    WHATSAPP("WhatsApp"),
    WHATSAPP_BUSINESS("WhatsApp Business"),
    YOUTUBE("YouTube"),
    TELEGRAM("Telegram"),
    CHROME("Chrome"),
    CAMERA("Camera"),
    MESSAGES("Messages"),
    CALCULATOR("Calculator"),
    GALLERY("Gallery"),
    MUSIC("Music"),
    WIFI("Wi-Fi Settings"),
    MOBILE_DATA("Mobile Data Panel"),
    BLUETOOTH("Bluetooth Settings"),
    SETTINGS("Settings"),
    CLOCK("Clock"),
    PHONE("Phone")
}

enum class MusicControlAction { PAUSE, RESUME, STOP, NEXT, PREVIOUS }
enum class BrightnessMode { UP, DOWN, MAX, MIN, SET_PERCENT }

sealed class ParsedIntent(val intentLabel: String) {
    data class Flashlight(val enabled: Boolean?) : ParsedIntent(
        when (enabled) {
            true -> "flashlight_on"
            false -> "flashlight_off"
            null -> "flashlight_toggle"
        }
    )
    data object Time : ParsedIntent("get_time")
    data object DateQuery : ParsedIntent("get_date")
    data object Battery : ParsedIntent("get_battery")
    data class Volume(val action: VolumeAction) : ParsedIntent("volume_${action.name.lowercase()}")
    data class Brightness(val mode: BrightnessMode, val percent: Int? = null) : ParsedIntent("brightness_${mode.name.lowercase()}")
    data class PlayMusic(val query: String, val appHint: String? = null) : ParsedIntent("play_music")
    data class MusicControl(val action: MusicControlAction) : ParsedIntent("music_${action.name.lowercase()}")
    data class Timer(val seconds: Int, val label: String) : ParsedIntent("set_timer")
    data class MathQuery(val expression: String, val formattedAnswer: String) : ParsedIntent("offline_math")
    data class TeachAlias(val spokenAlias: String, val targetName: String) : ParsedIntent("teach_contact_alias")
    data class TeachAppAlias(val spokenAlias: String, val targetAppName: String) : ParsedIntent("teach_app_alias")
    data class CallContact(val query: String) : ParsedIntent("call_contact")
    data class SetAlarm(val hour24: Int, val minute: Int, val timeLabel: String) : ParsedIntent("set_alarm")
    data class OpenApp(val target: AppTarget) : ParsedIntent("open_${target.name.lowercase()}")
    data class OpenAppQuery(val query: String) : ParsedIntent("open_app")
    data object CloseApp : ParsedIntent("close_app")
    data class Greeting(val reply: String) : ParsedIntent("greeting")
    data class Unknown(val cleanedText: String) : ParsedIntent("unknown")
}

/**
 * 100% offline structured intent parser + deterministic Android executor.
 * Recognizers never execute device actions directly; every utterance passes through
 * parseIntent() and deterministic safety checks first.
 */
object LocalIntentMatcher {

    data class ClarificationOption(
        val id: String,
        val displayName: String,
        val phoneLabel: String,
        val maskedNumber: String,
        val rawNumber: String,
        val packageName: String? = null,
        val trackUri: String? = null
    )

    data class ExecutionReport(
        val heardText: String,
        val replyText: String,
        val intentLabel: String,
        val matchedAction: Boolean,
        val clarificationPrompt: String = "",
        val clarificationOptions: List<ClarificationOption> = emptyList()
    )

    @Volatile
    private var torchEnabledState = false

    private val numberWords = mapOf(
        "zero" to 0, "one" to 1, "a" to 1, "an" to 1, "two" to 2, "three" to 3,
        "four" to 4, "five" to 5, "six" to 6, "seven" to 7, "eight" to 8, "nine" to 9,
        "ten" to 10, "eleven" to 11, "twelve" to 12, "thirteen" to 13, "fourteen" to 14,
        "fifteen" to 15, "sixteen" to 16, "seventeen" to 17, "eighteen" to 18, "nineteen" to 19,
        "twenty" to 20, "thirty" to 30, "forty" to 40, "fifty" to 50,
        "sixty" to 60, "seventy" to 70, "eighty" to 80, "ninety" to 90
    )

    /**
     * Pure deterministic parser suitable for direct JVM unit testing.
     */
    fun parseIntent(rawTranscript: String): ParsedIntent {
        val cleanedWake = rawTranscript
            .trim()
            .replace(Regex("^(hey\\s+alia|hi\\s+alia|ok\\s+alia|alia)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .trim()

        if (cleanedWake.isBlank()) {
            return ParsedIntent.Greeting("Yes, I am listening.")
        }

        // Strip trailing sentence punctuation and conversational politeness wrappers ("could you switch on...", "...for me?")
        val strippedPunct = cleanedWake
            .replace(Regex("[?!.,;:\\s]+$"), "")
            .trim()
            .ifBlank { cleanedWake }
        val cleaned = strippedPunct
            .replace(Regex("^(could you|can you|would you|will you|please|kindly)\\s+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s+(please|for me|right now|now)$", RegexOption.IGNORE_CASE), "")
            .trim()
            .ifBlank { strippedPunct }

        val lower = cleaned.lowercase(Locale.US)

        // 0a. Local app nickname teaching ("When I say chats, open WhatsApp")
        val appAliasMatch = Regex(
            """^(?:when(?:ever)?\s+i\s+say|if\s+i\s+say)\s+(.+?)\s*,?\s*(?:open|launch|start)\s+(.+)$""",
            RegexOption.IGNORE_CASE
        ).find(cleaned)
        if (appAliasMatch != null) {
            val alias = appAliasMatch.groupValues[1].trim().trim('"', '\'')
            val targetApp = appAliasMatch.groupValues[2].trim().trim('"', '\'')
            if (alias.isNotEmpty() && targetApp.isNotEmpty()) {
                return ParsedIntent.TeachAppAlias(alias, targetApp)
            }
        }

        // 0b. Local contact nickname teaching ("When I say Chris, I mean Christopher")
        val aliasMatch = Regex(
            """^(?:when(?:ever)?\s+i\s+say|if\s+i\s+say)\s+(.+?)\s*,?\s*(?:i\s+mean|call|that\s+means|use)\s+(.+)$""",
            RegexOption.IGNORE_CASE
        ).find(cleaned)
        if (aliasMatch != null) {
            val alias = aliasMatch.groupValues[1].trim().trim('"', '\'')
            val target = aliasMatch.groupValues[2].trim().trim('"', '\'')
            if (alias.isNotEmpty() && target.isNotEmpty()) {
                return ParsedIntent.TeachAlias(alias, target)
            }
        }

        // 0c. Close app / Go Home (checked BEFORE flashlight "close" rules so "close app" never turns off torch)
        val mentionsLight = Regex("""\b(light|lights|flashlight|flashlights|torch|lamp)\b""").containsMatchIn(lower) ||
            lower.contains("flash light")
        val mentionsDataControl = Regex("""\b(mobile\s+data|cellular\s+data|data\s+connection|data\s+settings|internet\s+panel|control\s+panel|internet\s+settings|network\s+settings|data)\b""").containsMatchIn(lower)
        val isCloseAppPhrase = !mentionsLight && !mentionsDataControl && (
            Regex("""^(?:go\s+home|go\s+to\s+home|go\s+to\s+(?:the\s+)?home\s+screen|home\s+screen|back\s+to\s+home|take\s+me\s+home|home)$""").containsMatchIn(lower) ||
            Regex("""^(?:close|exit|minimize|minimise|leave|quit|dismiss|shut\s+down)\s+(?:this\s+|the\s+|current\s+|my\s+)?(?:app|application|screen|window|.+)$""").containsMatchIn(lower) ||
            lower == "exit" ||
            lower == "minimize" ||
            lower == "minimise" ||
            lower == "close"
        )
        if (isCloseAppPhrase) {
            return ParsedIntent.CloseApp
        }

        // 1. Lights / Flashlight / Torch (including natural phrases like "I need some light")
        val wantsOn = Regex("""\b(turn on|switch on|put on|on|enable|open|need|want|give|shine)\b""").containsMatchIn(lower)
        val wantsOff = Regex("""\b(turn off|turn of|switch off|switch of|put off|shut off|off|of|disable|kill|close|stop)\b""").containsMatchIn(lower)

        if (
            (mentionsLight && wantsOff) ||
            lower.contains("lights off") ||
            lower.contains("light off") ||
            lower.contains("lights of") ||
            lower.contains("light of") ||
            lower.contains("torch off") ||
            lower.contains("turn it off") ||
            lower.contains("switch it off")
        ) {
            return ParsedIntent.Flashlight(false)
        }
        if (
            (mentionsLight && wantsOn) ||
            lower.contains("lights on") ||
            lower.contains("light on") ||
            lower.contains("light zone") ||
            lower.contains("torch on") ||
            lower.contains("turn it on") ||
            lower.contains("switch it on") ||
            lower.contains("i need some light") ||
            lower.contains("dark here") ||
            lower.contains("dark in here") ||
            lower.contains("can't see")
        ) {
            return ParsedIntent.Flashlight(true)
        }
        if (lower == "flashlight" || lower == "torch" || lower == "light" || lower == "lights") {
            return ParsedIntent.Flashlight(null)
        }

        // 2. Time & Date
        if (lower.contains("what time") || lower == "time" || lower.contains("current time") || lower.contains("tell me the time") || lower.contains("what's the time")) {
            return ParsedIntent.Time
        }
        if (lower.contains("what day") || lower.contains("today's date") || lower.contains("what is the date") || lower.contains("what date") || lower == "date" || lower == "today") {
            return ParsedIntent.DateQuery
        }

        // 3. Battery
        if (lower.contains("battery") || lower.contains("charge left") || lower.contains("power left") || lower.contains("charging")) {
            return ParsedIntent.Battery
        }

        // 4. Volume & Mute
        if (lower.contains("unmute") || lower.contains("sound on")) {
            return ParsedIntent.Volume(VolumeAction.UNMUTE)
        }
        if (lower.contains("mute") || lower.contains("silent") || lower.contains("quiet mode")) {
            return ParsedIntent.Volume(VolumeAction.MUTE)
        }
        if (lower.contains("volume up") || lower.contains("louder") || lower.contains("increase volume") || lower.contains("turn up") || lower.contains("raise volume")) {
            return ParsedIntent.Volume(VolumeAction.UP)
        }
        if (lower.contains("volume down") || lower.contains("quieter") || lower.contains("softer") || lower.contains("decrease volume") || lower.contains("lower volume") || lower.contains("turn down")) {
            return ParsedIntent.Volume(VolumeAction.DOWN)
        }

        // 4b. Screen Brightness ("increase brightness", "dim screen", "set brightness to 50 percent")
        if (lower.contains("brightness") || lower.contains("dim screen") || lower.contains("dim the screen") || lower == "dim" || lower == "brighter" || lower == "darker") {
            val pctMatch = Regex("""(\d{1,3})\s*(?:%|percent)?""").find(normalizeSpokenNumbers(lower))
            return when {
                pctMatch != null && lower.contains("brightness") -> {
                    val pct = (pctMatch.groupValues[1].toIntOrNull() ?: 50).coerceIn(5, 100)
                    ParsedIntent.Brightness(BrightnessMode.SET_PERCENT, pct)
                }
                lower.contains("max") || lower.contains("full") || lower.contains("highest") ->
                    ParsedIntent.Brightness(BrightnessMode.MAX, 100)
                lower.contains("min") || lower.contains("lowest") ->
                    ParsedIntent.Brightness(BrightnessMode.MIN, 10)
                lower.contains("up") || lower.contains("increase") || lower.contains("raise") || lower.contains("higher") || lower.contains("brighter") ->
                    ParsedIntent.Brightness(BrightnessMode.UP)
                else ->
                    ParsedIntent.Brightness(BrightnessMode.DOWN)
            }
        }

        // 4c. Music playback controls ("pause music", "resume", "next song", "previous song", "stop music")
        if (Regex("""^(?:pause|pause\s+(?:the\s+)?(?:music|song|track|playback))$""").containsMatchIn(lower)) {
            return ParsedIntent.MusicControl(MusicControlAction.PAUSE)
        }
        if (Regex("""^(?:resume|continue|unpause)(?:\s+(?:the\s+)?(?:music|song|track|playback))?$""").containsMatchIn(lower)) {
            return ParsedIntent.MusicControl(MusicControlAction.RESUME)
        }
        if (Regex("""^(?:stop\s+(?:the\s+)?(?:music|song|track|playing|playback)|stop\s+playing)$""").containsMatchIn(lower)) {
            return ParsedIntent.MusicControl(MusicControlAction.STOP)
        }
        if (Regex("""^(?:next|skip)(?:\s+(?:the\s+)?(?:song|track|music))?$""").containsMatchIn(lower)) {
            return ParsedIntent.MusicControl(MusicControlAction.NEXT)
        }
        if (Regex("""^(?:previous|prev|last\s+song|previous\s+song|previous\s+track|back\s+song)$""").containsMatchIn(lower)) {
            return ParsedIntent.MusicControl(MusicControlAction.PREVIOUS)
        }

        // 4d. Music search & play ("play Kampala", "play Eddy Kenzo on Spotify")
        val playAppMatch = Regex("""^play\s+(.+?)\s+(?:on|in|with|using)\s+(spotify|youtube\s+music|vlc|boomplay|samsung\s+music)$""", RegexOption.IGNORE_CASE).find(cleaned)
        if (playAppMatch != null) {
            val songQuery = playAppMatch.groupValues[1].trim()
            val appHint = playAppMatch.groupValues[2].trim()
            if (songQuery.isNotEmpty()) {
                return ParsedIntent.PlayMusic(songQuery, appHint)
            }
        }
        val playMatch = Regex("""^play\s+(?:the\s+song\s+|song\s+|track\s+|music\s+)?(.+)$""", RegexOption.IGNORE_CASE).find(cleaned)
        if (playMatch != null) {
            val songQuery = playMatch.groupValues[1].trim()
            if (songQuery.isNotEmpty() && songQuery.lowercase(Locale.US) !in setOf("a game", "video")) {
                return ParsedIntent.PlayMusic(songQuery, null)
            }
        }

        // 5. Timers
        if (lower.contains("timer") || lower.contains("countdown") || lower.contains("remind me in")) {
            val (sec, lbl) = extractTimerDuration(lower)
            return ParsedIntent.Timer(sec, lbl)
        }

        // 6. Phone calls ("Please call Joseph", "Ring Mom for me")
        val callMatch = Regex("""^(?:call|dial|phone|ring)\s+(?:my\s+|the\s+)?(.+)$""", RegexOption.IGNORE_CASE).find(cleaned)
        if (callMatch != null) {
            val query = callMatch.groupValues[1]
                .replace(Regex("\\s+(?:please|for me|now)$", RegexOption.IGNORE_CASE), "")
                .trim()
            if (query.isNotEmpty()) {
                return ParsedIntent.CallContact(query)
            }
        }

        // 7. Alarms
        if (lower.contains("alarm") || lower.contains("wake me")) {
            val (hour24, minute, label) = parseAlarmTime(lower)
            return ParsedIntent.SetAlarm(hour24, minute, label)
        }

        // 8. System Shortcuts & Dynamic Installed Apps
        if (lower.contains("take a photo") || lower.contains("selfie")) return ParsedIntent.OpenApp(AppTarget.CAMERA)
        if (lower == "wifi" || lower == "wi-fi" || lower.contains("wifi settings") || lower.contains("wi-fi settings") || lower.contains("open wifi") || lower.contains("open wi-fi")) {
            return ParsedIntent.OpenApp(AppTarget.WIFI)
        }
        if (
            mentionsDataControl ||
            lower == "internet" ||
            lower == "mobile network" ||
            lower == "cellular"
        ) {
            return ParsedIntent.OpenApp(AppTarget.MOBILE_DATA)
        }
        if (lower == "bluetooth" || lower.contains("bluetooth settings") || lower.contains("open bluetooth")) {
            return ParsedIntent.OpenApp(AppTarget.BLUETOOTH)
        }
        if (lower == "settings" || lower == "open settings" || lower == "phone settings" || lower == "system settings") {
            return ParsedIntent.OpenApp(AppTarget.SETTINGS)
        }

        val openAppMatch = Regex("""^(?:open|launch|start)\s+(?:the\s+|my\s+)?(.+)$""", RegexOption.IGNORE_CASE).find(cleaned)
        if (openAppMatch != null) {
            val rawAppQuery = openAppMatch.groupValues[1]
                .replace(Regex("\\s+(?:please|for me|now)$", RegexOption.IGNORE_CASE), "")
                .trim()
            val rawLower = rawAppQuery.lowercase(Locale.US)
            val appQuery = if (rawLower in InstalledAppResolver.knownBareAppWords()) {
                rawAppQuery
            } else {
                rawAppQuery.replace(Regex("\\s+app$", RegexOption.IGNORE_CASE), "").trim()
            }
            if (appQuery.isNotEmpty()) {
                val aqLower = appQuery.lowercase(Locale.US)
                return when (aqLower) {
                    "wifi", "wi-fi" -> ParsedIntent.OpenApp(AppTarget.WIFI)
                    "bluetooth" -> ParsedIntent.OpenApp(AppTarget.BLUETOOTH)
                    "settings" -> ParsedIntent.OpenApp(AppTarget.SETTINGS)
                    "camera" -> ParsedIntent.OpenApp(AppTarget.CAMERA)
                    "clock", "alarms" -> ParsedIntent.OpenApp(AppTarget.CLOCK)
                    else -> ParsedIntent.OpenAppQuery(appQuery)
                }
            }
        }

        // Bare known app names & common Vosk mishearings (e.g. "what's up", "WhatsApp", "YouTube")
        if (lower in InstalledAppResolver.knownBareAppWords()) {
            return when (lower) {
                "wifi", "wi-fi" -> ParsedIntent.OpenApp(AppTarget.WIFI)
                "bluetooth" -> ParsedIntent.OpenApp(AppTarget.BLUETOOTH)
                "settings" -> ParsedIntent.OpenApp(AppTarget.SETTINGS)
                "camera" -> ParsedIntent.OpenApp(AppTarget.CAMERA)
                "clock" -> ParsedIntent.OpenApp(AppTarget.CLOCK)
                else -> ParsedIntent.OpenAppQuery(cleaned)
            }
        }

        // 9. Quick offline math
        trySolveOfflineMath(lower)?.let { (expr, ans) ->
            return ParsedIntent.MathQuery(expr, ans)
        }

        // 10. Friendly everyday conversational replies
        if (Regex("""^(hi|hello|hey|good morning|good afternoon|good evening)\b""").containsMatchIn(lower)) {
            return ParsedIntent.Greeting("Hi! Try \"Lights on\", \"Battery level\", \"Set timer for 5 minutes\", or \"Call Mom\".")
        }
        if (lower.contains("how are you")) {
            return ParsedIntent.Greeting("Running 100% offline and ready to help.")
        }
        if (lower.contains("thank")) {
            return ParsedIntent.Greeting("You're welcome!")
        }
        if (lower.includesOrEqualsHelp(lower)) {
            return ParsedIntent.Greeting(
                "I am Alia, your offline assistant. Ask for lights on or off, time, date, battery, timers, alarms, volume, math, calls, or apps."
            )
        }

        return ParsedIntent.Unknown(cleaned)
    }

    private fun String.includesOrEqualsHelp(lower: String): Boolean =
        lower.contains("who are you") || lower.contains("what can you do") || lower == "help"

    fun executeBestMatch(context: Context, candidates: List<String>): Pair<String, String> {
        val report = executeBestMatchDetailed(
            context = context,
            candidates = candidates.map { RecognitionCandidate(it, null) }
        )
        return report.heardText to report.replyText
    }

    fun executeBestMatchDetailed(
        context: Context,
        candidates: List<RecognitionCandidate>
    ): ExecutionReport {
        val distinct = candidates
            .map { it.text.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
        if (distinct.isEmpty()) {
            return ExecutionReport("", "Yes, I am listening.", "idle", false)
        }

        var fallbackReport: ExecutionReport? = null
        for (candidate in distinct) {
            val report = executeSingleInternal(context, candidate)
            if (report.matchedAction) {
                return report
            }
            if (fallbackReport == null) {
                fallbackReport = report
            }
        }
        return fallbackReport ?: executeSingleInternal(context, distinct.first())
    }

    fun executeCommand(context: Context, rawTranscript: String): String {
        return executeSingleInternal(context, rawTranscript).replyText
    }

    fun dialClarificationOption(context: Context, option: ClarificationOption): String {
        val hasCall = ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) ==
            PackageManager.PERMISSION_GRANTED
        if (!hasCall) {
            AliaServiceState.requestContactsAndCallPermission("call ${option.displayName}")
            return "Please allow Phone access to call ${option.displayName}."
        }
        val callIntent = Intent(Intent.ACTION_CALL).apply {
            data = Uri.parse("tel:${option.rawNumber}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(callIntent)
        return "Calling ${option.displayName} (${option.phoneLabel})"
    }

    fun openClarificationOption(context: Context, option: ClarificationOption): String {
        val uri = option.trackUri
        if (!uri.isNullOrBlank()) {
            return com.alia.assistant.media.AliaMusicPlayer.playSingleUri(
                context = context,
                uriString = uri,
                title = option.displayName,
                artist = option.phoneLabel
            )
        }
        val pkg = option.packageName
        if (!pkg.isNullOrBlank()) {
            return launchPackage(context, pkg, option.displayName)
        }
        return dialClarificationOption(context, option)
    }

    fun resolveClarificationReply(
        spokenReply: String,
        options: List<ClarificationOption>
    ): ClarificationSelection {
        val lower = spokenReply.trim().lowercase(Locale.US)
        if (lower.isBlank()) return ClarificationSelection.Unrecognized
        if (Regex("""\b(no|cancel|stop|never mind|abort|wrong)\b""").containsMatchIn(lower)) {
            return ClarificationSelection.Cancelled
        }
        if (options.size == 1 && Regex("""\b(yes|yeah|yep|correct|right|confirm|dial|open|launch|play)\b""").containsMatchIn(lower)) {
            return ClarificationSelection.Selected(options[0])
        }
        if (Regex("""\b(third|3rd|option 3|option three)\b""").containsMatchIn(lower) && options.size >= 3) {
            return ClarificationSelection.Selected(options[2])
        }
        if (Regex("""\b(second|2nd|option 2|option two)\b""").containsMatchIn(lower) && options.size >= 2) {
            return ClarificationSelection.Selected(options[1])
        }
        if ((Regex("""\b(first|1st|option 1|option one)\b""").containsMatchIn(lower) || lower == "one") && options.isNotEmpty()) {
            return ClarificationSelection.Selected(options[0])
        }

        // Match distinguishing phone label (e.g. "mobile", "work") or contact token (e.g. "mukasa")
        val scored = options.mapNotNull { opt ->
            val labelHit = opt.phoneLabel.lowercase(Locale.US) in lower
            val nameTokens = opt.displayName.lowercase(Locale.US).split(Regex("\\s+"))
            val tokenHit = nameTokens.count { tok -> tok.length >= 2 && tok in lower }
            val score = (if (labelHit) 2 else 0) + tokenHit
            if (score > 0) opt to score else null
        }.sortedByDescending { it.second }

        if (scored.isNotEmpty() && (scored.size == 1 || scored[0].second > scored[1].second)) {
            return ClarificationSelection.Selected(scored[0].first)
        }
        return ClarificationSelection.Unrecognized
    }

    sealed class ClarificationSelection {
        data class Selected(val option: ClarificationOption) : ClarificationSelection()
        data object Cancelled : ClarificationSelection()
        data object Unrecognized : ClarificationSelection()
    }

    private fun executeSingleInternal(context: Context, rawTranscript: String): ExecutionReport {
        val parsed = parseIntent(rawTranscript)
        return when (parsed) {
            is ParsedIntent.Flashlight -> {
                val targetState = parsed.enabled ?: !torchEnabledState
                val reply = toggleFlashlight(context, targetState)
                ExecutionReport(rawTranscript, reply, parsed.intentLabel, true)
            }
            is ParsedIntent.Time -> {
                val formatted = SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date())
                ExecutionReport(rawTranscript, "It is $formatted", parsed.intentLabel, true)
            }
            is ParsedIntent.DateQuery -> {
                val formatted = SimpleDateFormat("EEEE, MMMM d", Locale.getDefault()).format(Date())
                ExecutionReport(rawTranscript, "Today is $formatted", parsed.intentLabel, true)
            }
            is ParsedIntent.Battery -> {
                ExecutionReport(rawTranscript, readBatteryStatus(context), parsed.intentLabel, true)
            }
            is ParsedIntent.Volume -> {
                val (dir, label) = when (parsed.action) {
                    VolumeAction.UP -> AudioManager.ADJUST_RAISE to "Volume turned up"
                    VolumeAction.DOWN -> AudioManager.ADJUST_LOWER to "Volume turned down"
                    VolumeAction.MUTE -> AudioManager.ADJUST_MUTE to "Media volume muted"
                    VolumeAction.UNMUTE -> AudioManager.ADJUST_UNMUTE to "Media volume unmuted"
                }
                ExecutionReport(rawTranscript, adjustMediaVolume(context, dir, label), parsed.intentLabel, true)
            }
            is ParsedIntent.Brightness -> handleBrightness(context, rawTranscript, parsed)
            is ParsedIntent.PlayMusic -> handlePlayMusic(context, rawTranscript, parsed)
            is ParsedIntent.MusicControl -> {
                val reply = when (parsed.action) {
                    MusicControlAction.PAUSE -> com.alia.assistant.media.AliaMusicPlayer.pause(manual = true)
                    MusicControlAction.RESUME -> com.alia.assistant.media.AliaMusicPlayer.resume()
                    MusicControlAction.STOP -> com.alia.assistant.media.AliaMusicPlayer.stop()
                    MusicControlAction.NEXT -> com.alia.assistant.media.AliaMusicPlayer.next(context)
                    MusicControlAction.PREVIOUS -> com.alia.assistant.media.AliaMusicPlayer.previous(context)
                }
                ExecutionReport(rawTranscript, reply, parsed.intentLabel, true)
            }
            is ParsedIntent.Timer -> {
                ExecutionReport(rawTranscript, startTimerIntent(context, parsed.seconds, parsed.label), parsed.intentLabel, true)
            }
            is ParsedIntent.MathQuery -> {
                ExecutionReport(rawTranscript, "The answer is ${parsed.formattedAnswer}", parsed.intentLabel, true)
            }
            is ParsedIntent.TeachAlias -> {
                AliaSettingsStore.saveAlias(context, parsed.spokenAlias, parsed.targetName)
                ExecutionReport(
                    rawTranscript,
                    "Got it. When you say ${parsed.spokenAlias}, I will match ${parsed.targetName}.",
                    parsed.intentLabel,
                    true
                )
            }
            is ParsedIntent.TeachAppAlias -> {
                val installed = InstalledAppResolver.loadInstalledApps(context)
                val match = InstalledAppResolver.resolve(parsed.targetAppName, installed)
                val resolvedPkg = (match as? AppResolution.DirectOpen)?.app?.packageName.orEmpty()
                val resolvedName = (match as? AppResolution.DirectOpen)?.app?.displayName ?: parsed.targetAppName
                AliaSettingsStore.saveAppAlias(context, parsed.spokenAlias, resolvedName, resolvedPkg)
                ExecutionReport(
                    rawTranscript,
                    "Saved! Saying \"${parsed.spokenAlias}\" will open $resolvedName.",
                    parsed.intentLabel,
                    true
                )
            }
            is ParsedIntent.CloseApp -> {
                ExecutionReport(rawTranscript, goHome(context), parsed.intentLabel, true)
            }
            is ParsedIntent.CallContact -> handleCallContact(context, rawTranscript, parsed.query, parsed.intentLabel)
            is ParsedIntent.SetAlarm -> handleSetAlarm(context, rawTranscript, parsed, parsed.intentLabel)
            is ParsedIntent.OpenApp -> {
                val reply = openAppTarget(context, parsed.target)
                ExecutionReport(rawTranscript, reply, parsed.intentLabel, true)
            }
            is ParsedIntent.OpenAppQuery -> handleOpenAppQuery(context, rawTranscript, parsed.query, parsed.intentLabel)
            is ParsedIntent.Greeting -> ExecutionReport(rawTranscript, parsed.reply, parsed.intentLabel, true)
            is ParsedIntent.Unknown -> ExecutionReport(
                rawTranscript,
                "Heard \"${parsed.cleanedText}\" — try \"Lights on\", \"Open WhatsApp\", \"Close app\", or \"Call Mom\".",
                parsed.intentLabel,
                false
            )
        }
    }

    private fun handleOpenAppQuery(
        context: Context,
        original: String,
        appQuery: String,
        intentLabel: String
    ): ExecutionReport {
        val apps = InstalledAppResolver.loadInstalledApps(context)
        val aliases = AliaSettingsStore.getAppAliases(context)
        return when (val resolution = InstalledAppResolver.resolve(appQuery, apps, aliases)) {
            is AppResolution.DirectOpen -> {
                val reply = launchPackage(context, resolution.app.packageName, resolution.app.displayName)
                ExecutionReport(original, reply, "open_${resolution.app.displayName.lowercase(Locale.US).replace(Regex("[^a-z0-9]+"), "_")}", true)
            }
            is AppResolution.NeedsClarification -> {
                val options = resolution.candidates.map { cand ->
                    ClarificationOption(
                        id = "app_${cand.app.packageName}",
                        displayName = cand.app.displayName,
                        phoneLabel = "Installed app",
                        maskedNumber = cand.app.packageName,
                        rawNumber = "",
                        packageName = cand.app.packageName
                    )
                }
                ExecutionReport(
                    heardText = original,
                    replyText = resolution.prompt,
                    intentLabel = "app_clarification",
                    matchedAction = true,
                    clarificationPrompt = resolution.prompt,
                    clarificationOptions = options
                )
            }
            is AppResolution.NoMatch -> {
                val qLower = appQuery.lowercase(Locale.US)
                val fallback = when {
                    qLower.contains("message") || qLower.contains("sms") || qLower.contains("text") ->
                        openAppTarget(context, AppTarget.MESSAGES)
                    qLower.contains("calc") -> openAppTarget(context, AppTarget.CALCULATOR)
                    qLower.contains("gallery") || qLower.contains("photo") -> openAppTarget(context, AppTarget.GALLERY)
                    qLower.contains("music") -> openAppTarget(context, AppTarget.MUSIC)
                    qLower.contains("camera") -> openAppTarget(context, AppTarget.CAMERA)
                    qLower.contains("phone") || qLower.contains("dialer") -> openAppTarget(context, AppTarget.PHONE)
                    qLower.contains("setting") -> openAppTarget(context, AppTarget.SETTINGS)
                    else -> null
                }
                if (fallback != null) {
                    ExecutionReport(original, fallback, intentLabel, true)
                } else {
                    ExecutionReport(
                        original,
                        "I could not find an app matching \"$appQuery\". Try teaching a nickname in Voice settings.",
                        intentLabel,
                        false
                    )
                }
            }
        }
    }

    private fun goHome(context: Context): String {
        val homeIntent = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_HOME)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(homeIntent)
            "Going home"
        }.getOrElse {
            "Unable to return to home screen"
        }
    }

    private fun handleBrightness(
        context: Context,
        original: String,
        parsed: ParsedIntent.Brightness
    ): ExecutionReport {
        if (!Settings.System.canWrite(context)) {
            AliaServiceState.requestWriteSettingsPermission(original)
            return ExecutionReport(
                original,
                "Please allow Modify system settings to change screen brightness.",
                parsed.intentLabel,
                true
            )
        }

        return runCatching {
            val resolver = context.contentResolver
            val currentRaw = Settings.System.getInt(resolver, Settings.System.SCREEN_BRIGHTNESS, 128).coerceIn(0, 255)
            val currentPct = ((currentRaw / 255f) * 100f).toInt().coerceIn(5, 100)
            val targetPct = when (parsed.mode) {
                BrightnessMode.SET_PERCENT -> (parsed.percent ?: currentPct).coerceIn(5, 100)
                BrightnessMode.MAX -> 100
                BrightnessMode.MIN -> 10
                BrightnessMode.UP -> (currentPct + 20).coerceAtMost(100)
                BrightnessMode.DOWN -> (currentPct - 20).coerceAtLeast(10)
            }
            val targetRaw = ((targetPct / 100f) * 255f).toInt().coerceIn(10, 255)
            Settings.System.putInt(resolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
            Settings.System.putInt(resolver, Settings.System.SCREEN_BRIGHTNESS, targetRaw)
            ExecutionReport(original, "Brightness set to $targetPct percent", parsed.intentLabel, true)
        }.getOrElse {
            ExecutionReport(original, "Unable to change brightness on this device.", parsed.intentLabel, true)
        }
    }

    private fun handlePlayMusic(
        context: Context,
        original: String,
        parsed: ParsedIntent.PlayMusic
    ): ExecutionReport {
        // Explicit streaming/external music app request hands off directly via MEDIA_PLAY_FROM_SEARCH
        if (!parsed.appHint.isNullOrBlank()) {
            val reply = launchMusicAppSearch(context, parsed.query, parsed.appHint)
            return ExecutionReport(original, reply, parsed.intentLabel, true)
        }

        if (!LocalMusicResolver.hasAudioPermission(context)) {
            AliaServiceState.requestAudioLibraryPermission(original)
            return ExecutionReport(
                original,
                "Please allow Music & Audio access so Alia can search songs saved on your phone.",
                parsed.intentLabel,
                true
            )
        }

        val tracks = LocalMusicResolver.loadLocalSongs(context)
        return when (val resolution = LocalMusicResolver.resolve(parsed.query, tracks)) {
            is MusicResolution.DirectPlay -> {
                val reply = com.alia.assistant.media.AliaMusicPlayer.playQueue(
                    context = context,
                    tracks = resolution.queue,
                    startIndex = resolution.startIndex
                )
                ExecutionReport(original, reply, parsed.intentLabel, true)
            }
            is MusicResolution.NeedsClarification -> {
                val options = resolution.candidates.map { cand ->
                    ClarificationOption(
                        id = "song_${cand.track.id}",
                        displayName = cand.track.title,
                        phoneLabel = cand.track.artist,
                        maskedNumber = cand.track.album.ifBlank { "Local song" },
                        rawNumber = "",
                        trackUri = cand.track.contentUri
                    )
                }
                ExecutionReport(
                    heardText = original,
                    replyText = resolution.prompt,
                    intentLabel = "music_clarification",
                    matchedAction = true,
                    clarificationPrompt = resolution.prompt,
                    clarificationOptions = options
                )
            }
            is MusicResolution.NoMatch -> {
                val reply = launchMusicAppSearch(context, parsed.query, null)
                ExecutionReport(original, reply, parsed.intentLabel, true)
            }
        }
    }

    private fun launchMusicAppSearch(context: Context, query: String, appHint: String?): String {
        val intent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
            putExtra(android.app.SearchManager.QUERY, query)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            when (appHint?.lowercase(Locale.US)) {
                "spotify" -> setPackage("com.spotify.music")
                "youtube music" -> setPackage("com.google.android.apps.youtube.music")
                "vlc" -> setPackage("org.videolan.vlc")
                "boomplay" -> setPackage("com.afmobi.boomplayer")
                "samsung music" -> setPackage("com.sec.android.app.music")
            }
        }
        val started = runCatching { context.startActivity(intent) }.isSuccess
        return if (started) {
            if (appHint != null) "Searching for $query in $appHint"
            else "No local song matched; searching music apps for $query"
        } else {
            "I could not find \"$query\" on your phone or in a music app."
        }
    }

    private fun handleCallContact(
        context: Context,
        original: String,
        nameQuery: String,
        intentLabel: String
    ): ExecutionReport {
        val hasContacts = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) ==
            PackageManager.PERMISSION_GRANTED
        val hasCall = ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) ==
            PackageManager.PERMISSION_GRANTED

        if (!hasContacts || !hasCall) {
            AliaServiceState.requestContactsAndCallPermission(original)
            return ExecutionReport(
                original,
                "Please allow Contacts & Phone access to call $nameQuery.",
                intentLabel,
                true
            )
        }

        val contacts = ContactResolver.loadDeviceContacts(context)
        val aliases = AliaSettingsStore.getAliases(context)
        return when (val resolution = ContactResolver.resolve(nameQuery, contacts, aliases)) {
            is ContactResolution.DirectDial -> {
                val callIntent = Intent(Intent.ACTION_CALL).apply {
                    data = Uri.parse("tel:${resolution.phone.number}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(callIntent)
                ExecutionReport(
                    original,
                    "Calling ${resolution.contact.displayName} (${resolution.phone.typeLabel})",
                    intentLabel,
                    true
                )
            }
            is ContactResolution.NeedsClarification -> {
                val options = if (resolution.numberChoicesForSingleContact != null) {
                    val contact = resolution.numberChoicesForSingleContact
                    contact.phones.mapIndexed { idx, phone ->
                        ClarificationOption(
                            id = "${contact.contactId}_$idx",
                            displayName = contact.displayName,
                            phoneLabel = phone.typeLabel,
                            maskedNumber = ContactResolver.maskPhone(phone.number),
                            rawNumber = phone.number
                        )
                    }
                } else {
                    resolution.candidates.mapNotNull { cand ->
                        val primary = cand.contact.phones.firstOrNull() ?: return@mapNotNull null
                        ClarificationOption(
                            id = cand.contact.contactId,
                            displayName = cand.contact.displayName,
                            phoneLabel = primary.typeLabel,
                            maskedNumber = ContactResolver.maskPhone(primary.number),
                            rawNumber = primary.number
                        )
                    }
                }
                ExecutionReport(
                    heardText = original,
                    replyText = resolution.prompt,
                    intentLabel = "call_clarification",
                    matchedAction = true,
                    clarificationPrompt = resolution.prompt,
                    clarificationOptions = options
                )
            }
            is ContactResolution.NoMatch -> {
                ExecutionReport(
                    original,
                    "I could not find a contact matching \"$nameQuery\". Please repeat or teach a nickname.",
                    intentLabel,
                    true
                )
            }
        }
    }

    private fun extractTimerDuration(lower: String): Pair<Int, String> {
        val withDigits = normalizeSpokenNumbers(lower)
        val match = Regex(
            """(\d+)\s*(hour|hours|hr|hrs|minute|minutes|min|mins|second|seconds|sec|secs)""",
            RegexOption.IGNORE_CASE
        ).find(withDigits)

        if (match != null) {
            val qty = (match.groupValues[1].toIntOrNull() ?: 1).coerceAtLeast(1)
            val unit = match.groupValues[2].lowercase(Locale.US)
            return when {
                unit.startsWith("hour") || unit.startsWith("hr") -> qty * 3600 to "$qty hour${if (qty > 1) "s" else ""}"
                unit.startsWith("min") -> qty * 60 to "$qty minute${if (qty > 1) "s" else ""}"
                else -> qty to "$qty second${if (qty > 1) "s" else ""}"
            }
        }
        if (lower.contains("half a minute")) return 30 to "30 seconds"
        return 60 to "1 minute"
    }

    private fun parseAlarmTime(lower: String): Triple<Int, Int, String> {
        val withDigits = normalizeSpokenNumbers(lower)
        val match = Regex("""(\d{1,2}):(\d{2})\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\d{1,2})\s+(\d{2})\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\d{1,2})\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)

        var hour = match?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 7
        val hasMin = (match?.groupValues?.size ?: 0) >= 4 && match?.groupValues?.getOrNull(2)?.all { it.isDigit() } == true
        val minute = if (hasMin) (match?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0) else 0
        val meridiemRaw = if (hasMin) match?.groupValues?.getOrNull(3) else match?.groupValues?.getOrNull(2)
        val meridiem = meridiemRaw?.lowercase(Locale.US) ?: ""

        if (meridiem == "pm" && hour < 12) hour += 12
        if (meridiem == "am" && hour == 12) hour = 0
        val h24 = hour.coerceIn(0, 23)
        val m = minute.coerceIn(0, 59)
        val dispPeriod = if (h24 >= 12) "PM" else "AM"
        val dispHour = if (h24 % 12 == 0) 12 else h24 % 12
        val dispMin = m.toString().padStart(2, '0')
        return Triple(h24, m, "$dispHour:$dispMin $dispPeriod")
    }

    internal fun trySolveOfflineMath(lower: String): Pair<String, String>? {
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
            "/" -> if (b == 0.0) return "$a / $b" to "cannot divide by zero" else a / b
            else -> return null
        }

        val formatted = if (result % 1.0 == 0.0) {
            result.toLong().toString()
        } else {
            String.format(Locale.US, "%.2f", result).trimEnd('0').trimEnd('.')
        }
        return "$a $op $b" to formatted
    }

    private fun normalizeSpokenNumbers(input: String): String {
        val tokens = input.lowercase(Locale.US).split(Regex("\\s+"))
        val out = mutableListOf<String>()
        var i = 0
        while (i < tokens.size) {
            val t = tokens[i]
            val num = numberWords[t]
            if (num != null && t != "a" && t != "an") {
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

    private fun startTimerIntent(context: Context, seconds: Int, label: String): String {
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

    private fun openAppTarget(context: Context, target: AppTarget): String {
        return when (target) {
            AppTarget.WHATSAPP -> launchPackage(context, "com.whatsapp", target.displayName)
            AppTarget.WHATSAPP_BUSINESS -> launchPackage(context, "com.whatsapp.w4b", target.displayName)
            AppTarget.YOUTUBE -> launchPackage(context, "com.google.android.youtube", target.displayName)
            AppTarget.TELEGRAM -> launchPackage(context, "org.telegram.messenger", target.displayName)
            AppTarget.CHROME -> launchPackage(context, "com.android.chrome", target.displayName)
            AppTarget.CAMERA -> openCamera(context)
            AppTarget.MESSAGES -> launchCategory(context, Intent.CATEGORY_APP_MESSAGING, target.displayName)
            AppTarget.CALCULATOR -> launchCategory(context, Intent.CATEGORY_APP_CALCULATOR, target.displayName)
            AppTarget.GALLERY -> launchCategory(context, Intent.CATEGORY_APP_GALLERY, target.displayName)
            AppTarget.MUSIC -> launchCategory(context, Intent.CATEGORY_APP_MUSIC, target.displayName)
            AppTarget.WIFI -> launchAction(context, Settings.ACTION_WIFI_SETTINGS, target.displayName)
            AppTarget.MOBILE_DATA -> openInternetPanel(context)
            AppTarget.BLUETOOTH -> launchAction(context, Settings.ACTION_BLUETOOTH_SETTINGS, target.displayName)
            AppTarget.SETTINGS -> launchAction(context, Settings.ACTION_SETTINGS, target.displayName)
            AppTarget.CLOCK -> launchAction(context, AlarmClock.ACTION_SHOW_ALARMS, target.displayName)
            AppTarget.PHONE -> launchAction(context, Intent.ACTION_DIAL, target.displayName)
        }
    }

    private fun openInternetPanel(context: Context): String {
        val candidates = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                add(Settings.Panel.ACTION_INTERNET_CONNECTIVITY to "Opening the Internet & Mobile Data panel so you can tap Data.")
            }
            add(Settings.ACTION_DATA_ROAMING_SETTINGS to "Opening Mobile Data settings so you can tap Data.")
            add(Settings.ACTION_WIRELESS_SETTINGS to "Opening Network settings so you can tap Data.")
        }
        for ((action, reply) in candidates) {
            val intent = Intent(action).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val started = runCatching { context.startActivity(intent) }.isSuccess
            if (started) return reply
        }
        return "Mobile Data settings unavailable on this phone."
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

    private fun handleSetAlarm(
        context: Context,
        original: String,
        parsed: ParsedIntent.SetAlarm,
        intentLabel: String
    ): ExecutionReport {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            if (!alarmManager.canScheduleExactAlarms()) {
                AliaServiceState.requestExactAlarmPermission(original)
                return ExecutionReport(
                    original,
                    "Please allow exact alarms to set your alarm.",
                    intentLabel,
                    true
                )
            }
        }

        val alarmIntent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, parsed.hour24)
            putExtra(AlarmClock.EXTRA_MINUTES, parsed.minute)
            putExtra(AlarmClock.EXTRA_MESSAGE, "Alia Offline Alarm")
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val reply = runCatching {
            context.startActivity(alarmIntent)
            "Alarm set for ${parsed.timeLabel}"
        }.getOrElse {
            "Clock app unavailable to set alarm"
        }
        return ExecutionReport(original, reply, intentLabel, true)
    }
}
