import { AndroidProjectFile } from '../../types/alia';

export const INTENT_AND_CONTACT_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/com/alia/assistant/intent/ContactResolver.kt',
    name: 'ContactResolver.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Multi-factor local Contact Resolver aggregating phone numbers per contact identity, scoring exact/token/fuzzy/phonetic/alias matches, and enforcing ambiguity safety.',
    content: `package com.alia.assistant.intent

import android.content.Context
import android.provider.ContactsContract
import com.alia.assistant.voice.ContactAlias
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

data class PhoneEntry(
    val number: String,
    val typeLabel: String
)

data class ContactIdentity(
    val contactId: String,
    val displayName: String,
    val phones: List<PhoneEntry>
)

data class ContactMatchCandidate(
    val contact: ContactIdentity,
    val score: Float,
    val matchedVia: String
)

sealed class ContactResolution {
    data class DirectDial(
        val contact: ContactIdentity,
        val phone: PhoneEntry,
        val score: Float,
        val reason: String
    ) : ContactResolution()

    data class NeedsClarification(
        val query: String,
        val prompt: String,
        val candidates: List<ContactMatchCandidate>,
        val numberChoicesForSingleContact: ContactIdentity? = null
    ) : ContactResolution()

    data class NoMatch(val query: String) : ContactResolution()
}

/**
 * Pure local Contact Resolver. Contacts never leave the device.
 *
 * Scoring pipeline:
 * 1. User-taught local aliases ("When I say Chris, I mean Christopher")
 * 2. Exact & case-insensitive name match
 * 3. Token-based overlap (e.g. "Joseph" -> "Joseph Mukasa")
 * 4. Prefix & substring matching
 * 5. Edit-distance / Jaro-Winkler similarity (speech misspellings)
 * 6. Phonetic similarity (Metaphone-style key for e.g. Josef/Joseph, Kris/Chris, Sara/Sarah)
 */
object ContactResolver {

    const val AUTO_DIAL_MIN_SCORE = 0.78f
    const val AUTO_DIAL_MIN_MARGIN = 0.14f
    const val CLARIFY_MIN_SCORE = 0.50f

    fun loadDeviceContacts(context: Context): List<ContactIdentity> {
        val grouped = linkedMapOf<String, MutablePair>()
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.TYPE,
            ContactsContract.CommonDataKinds.Phone.LABEL
        )

        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            null
        )?.use { cursor ->
            val idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID)
            val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            val typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE)
            val labelIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL)

            while (cursor.moveToNext()) {
                val contactId = cursor.getString(idIdx)?.trim() ?: continue
                val displayName = cursor.getString(nameIdx)?.trim().orEmpty()
                val rawNumber = cursor.getString(numIdx)?.trim().orEmpty()
                if (displayName.isEmpty() || rawNumber.isEmpty()) continue

                val typeInt = if (typeIdx >= 0) cursor.getInt(typeIdx) else ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE
                val customLabel = if (labelIdx >= 0) cursor.getString(labelIdx) else null
                val typeLabel = ContactsContract.CommonDataKinds.Phone.getTypeLabel(
                    context.resources,
                    typeInt,
                    customLabel
                ).toString().ifBlank { "Phone" }

                val bucket = grouped.getOrPut(contactId) { MutablePair(displayName) }
                val normalizedDigits = rawNumber.filter { it.isDigit() || it == '+' }
                val alreadyHasNumber = bucket.phones.any {
                    it.number.filter { ch -> ch.isDigit() || ch == '+' } == normalizedDigits
                }
                if (!alreadyHasNumber) {
                    bucket.phones.add(PhoneEntry(rawNumber, typeLabel))
                }
            }
        }

        return grouped.entries.map { (id, data) ->
            ContactIdentity(contactId = id, displayName = data.displayName, phones = data.phones.toList())
        }
    }

    fun resolve(
        rawQuery: String,
        contacts: List<ContactIdentity>,
        aliases: List<ContactAlias> = emptyList()
    ): ContactResolution {
        val cleanQuery = normalizeName(rawQuery)
        if (cleanQuery.isBlank() || contacts.isEmpty()) {
            return ContactResolution.NoMatch(rawQuery.trim())
        }

        val ranked = scoreAndRankCandidates(cleanQuery, contacts, aliases)
        if (ranked.isEmpty() || ranked.first().score < CLARIFY_MIN_SCORE) {
            return ContactResolution.NoMatch(rawQuery.trim())
        }

        val top = ranked.first()
        val second = ranked.getOrNull(1)
        val marginOk = second == null || (top.score - second.score) >= AUTO_DIAL_MIN_MARGIN

        if (top.score >= AUTO_DIAL_MIN_SCORE && marginOk) {
            return if (top.contact.phones.size <= 1) {
                val phone = top.contact.phones.firstOrNull() ?: return ContactResolution.NoMatch(rawQuery.trim())
                ContactResolution.DirectDial(
                    contact = top.contact,
                    phone = phone,
                    score = top.score,
                    reason = top.matchedVia
                )
            } else {
                ContactResolution.NeedsClarification(
                    query = rawQuery.trim(),
                    prompt = "\${top.contact.displayName} has \${top.contact.phones.size} numbers. Which one: \${top.contact.phones.joinToString(", ") { it.typeLabel }}?",
                    candidates = listOf(top),
                    numberChoicesForSingleContact = top.contact
                )
            }
        }

        // Ambiguous multiple candidates or borderline confidence -> ask user clearly
        val closeCandidates = ranked
            .filter { it.score >= CLARIFY_MIN_SCORE && (top.score - it.score) <= 0.18f }
            .take(3)
            .ifEmpty { listOf(top) }

        val prompt = if (closeCandidates.size >= 2) {
            val names = closeCandidates.take(2).joinToString(" or ") { it.contact.displayName }
            "Did you mean \$names?"
        } else {
            "Did you mean \${top.contact.displayName}? Say yes or no."
        }

        return ContactResolution.NeedsClarification(
            query = rawQuery.trim(),
            prompt = prompt,
            candidates = closeCandidates
        )
    }

    fun scoreAndRankCandidates(
        rawQuery: String,
        contacts: List<ContactIdentity>,
        aliases: List<ContactAlias> = emptyList()
    ): List<ContactMatchCandidate> {
        val normalizedQuery = normalizeName(rawQuery)
        if (normalizedQuery.isBlank()) return emptyList()

        // Expand any matching saved alias -> boosted target contact names
        val aliasTargets = aliases.mapNotNull { alias ->
            val aliasNorm = normalizeName(alias.spokenAlias)
            if (aliasNorm.isEmpty()) null
            else {
                val sim = stringSimilarity(normalizedQuery, aliasNorm)
                if (aliasNorm == normalizedQuery || sim >= 0.84f) {
                    normalizeName(alias.targetContactName) to (if (aliasNorm == normalizedQuery) 0.99f else 0.90f * sim)
                } else null
            }
        }

        return contacts.mapNotNull { contact ->
            if (contact.phones.isEmpty()) return@mapNotNull null
            val scored = scoreSingleContact(normalizedQuery, contact, aliasTargets)
            if (scored.score > 0f) scored else null
        }.sortedByDescending { it.score }
    }

    private fun scoreSingleContact(
        query: String,
        contact: ContactIdentity,
        aliasTargets: List<Pair<String, Float>>
    ): ContactMatchCandidate {
        val nameNorm = normalizeName(contact.displayName)
        if (nameNorm.isEmpty()) return ContactMatchCandidate(contact, 0f, "empty")

        var bestScore = 0f
        var bestReason = "fuzzy"

        fun consider(score: Float, reason: String) {
            if (score > bestScore) {
                bestScore = score
                bestReason = reason
            }
        }

        // 1. Saved nickname/alias match
        for ((targetNorm, aliasWeight) in aliasTargets) {
            if (nameNorm == targetNorm) {
                consider(aliasWeight, "saved alias")
            } else if (nameNorm.split(" ").contains(targetNorm) || nameNorm.startsWith(targetNorm)) {
                consider((aliasWeight - 0.05f).coerceAtLeast(0f), "saved alias")
            } else {
                val targetSim = stringSimilarity(targetNorm, nameNorm)
                if (targetSim >= 0.80f) {
                    consider((aliasWeight * targetSim).coerceAtMost(0.95f), "saved alias")
                }
            }
        }

        // 2. Exact full-name match
        if (query == nameNorm) {
            consider(1.0f, "exact")
        }

        val queryTokens = query.split(" ").filter { it.isNotBlank() }
        val nameTokens = nameNorm.split(" ").filter { it.isNotBlank() }

        // 3. Single-token or multi-token exact overlap
        if (queryTokens.size == 1 && nameTokens.contains(queryTokens[0])) {
            val isFirstToken = nameTokens.firstOrNull() == queryTokens[0]
            consider(if (isFirstToken) 0.88f else 0.83f, "token match")
        } else if (queryTokens.isNotEmpty() && nameTokens.isNotEmpty()) {
            val matchedCount = queryTokens.count { qt ->
                nameTokens.any { nt -> nt == qt || (qt.length >= 3 && stringSimilarity(qt, nt) >= 0.84f) }
            }
            if (matchedCount > 0) {
                val ratio = matchedCount.toFloat() / max(queryTokens.size, nameTokens.size).toFloat()
                val partialCoverage = matchedCount.toFloat() / queryTokens.size.toFloat()
                consider(0.68f + (ratio * 0.16f) + (partialCoverage * 0.08f), "token overlap")
            }
        }

        // 4. Prefix & substring matching
        if (nameNorm.startsWith(query) && query.length >= 3) {
            consider(0.84f, "prefix")
        } else if (nameNorm.contains(query) && query.length >= 3) {
            consider(0.75f, "partial")
        }

        // 5. Edit-distance / Jaro-Winkler similarity against full name & individual tokens
        val fullSim = stringSimilarity(query, nameNorm)
        if (fullSim >= 0.65f) {
            consider(fullSim * 0.92f, "fuzzy similarity")
        }
        if (queryTokens.size == 1) {
            val bestTokenSim = nameTokens.maxOfOrNull { nt -> stringSimilarity(queryTokens[0], nt) } ?: 0f
            if (bestTokenSim >= 0.72f) {
                consider(bestTokenSim * 0.86f, "fuzzy token")
            }
        }

        // 6. Phonetic similarity (helps Vosk misspellings like Josef/Joseph, Sara/Sarah, Kris/Chris)
        val qPhonetic = phoneticKey(query)
        val nPhonetic = phoneticKey(nameNorm)
        if (qPhonetic.isNotEmpty() && nPhonetic.isNotEmpty()) {
            if (qPhonetic == nPhonetic) {
                consider(0.80f, "phonetic exact")
            } else if (queryTokens.size == 1) {
                val qTokenPh = phoneticKey(queryTokens[0])
                val matchesTokenPh = nameTokens.any { nt ->
                    val nPh = phoneticKey(nt)
                    nPh.isNotEmpty() && (nPh == qTokenPh || (nPh.length >= 3 && levenshteinDistance(qTokenPh, nPh) <= 1))
                }
                if (matchesTokenPh) {
                    consider(0.74f, "phonetic token")
                }
            }
        }

        return ContactMatchCandidate(contact, bestScore.coerceIn(0f, 1f), bestReason)
    }

    fun maskPhone(number: String): String {
        val clean = number.trim()
        if (clean.length <= 4) return clean
        val suffix = clean.takeLast(3)
        val prefix = if (clean.startsWith("+") && clean.length >= 7) clean.take(4) + " " else ""
        return "\$prefix••• \$suffix"
    }

    fun normalizeName(input: String): String =
        input.lowercase(Locale.US)
            .replace(Regex("[^a-z0-9\\\\s]"), " ")
            .replace(Regex("\\\\s+"), " ")
            .trim()

    internal fun stringSimilarity(a: String, b: String): Float {
        if (a == b) return 1f
        if (a.isEmpty() || b.isEmpty()) return 0f
        val maxLen = max(a.length, b.length)
        val lev = 1f - (levenshteinDistance(a, b).toFloat() / maxLen.toFloat())
        val jw = jaroWinkler(a, b)
        return max(lev, jw)
    }

    internal fun levenshteinDistance(a: String, b: String): Int {
        if (a == b) return 0
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = min(min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost)
            }
            System.arraycopy(curr, 0, prev, 0, b.length + 1)
        }
        return prev[b.length]
    }

    private fun jaroWinkler(s1: String, s2: String): Float {
        if (s1 == s2) return 1f
        val len1 = s1.length
        val len2 = s2.length
        val maxDist = max(0, max(len1, len2) / 2 - 1)
        val match1 = BooleanArray(len1)
        val match2 = BooleanArray(len2)
        var matches = 0
        for (i in 0 until len1) {
            val start = max(0, i - maxDist)
            val end = min(i + maxDist + 1, len2)
            for (j in start until end) {
                if (match2[j] || s1[i] != s2[j]) continue
                match1[i] = true
                match2[j] = true
                matches++
                break
            }
        }
        if (matches == 0) return 0f
        var t = 0
        var k = 0
        for (i in 0 until len1) {
            if (!match1[i]) continue
            while (!match2[k]) k++
            if (s1[i] != s2[k]) t++
            k++
        }
        val m = matches.toFloat()
        val jaro = (m / len1 + m / len2 + (m - t / 2f) / m) / 3f
        var prefix = 0
        val limit = min(4, min(len1, len2))
        while (prefix < limit && s1[prefix] == s2[prefix]) prefix++
        return jaro + prefix * 0.1f * (1f - jaro)
    }

    /**
     * Compact phonetic key tailored for English + East African names
     * (handles ph->f, ch/ck->k, sch->sh, c->k/s, silent h, double letters, y/i).
     */
    internal fun phoneticKey(raw: String): String {
        var s = raw.lowercase(Locale.US).replace(Regex("[^a-z]"), "")
        if (s.isEmpty()) return ""
        s = s.replace("ph", "f")
            .replace("gh", "g")
            .replace("ck", "k")
            .replace("ch", "k")
            .replace("sh", "s")
            .replace("th", "t")
            .replace(Regex("c(?=[ei])"), "s")
            .replace("c", "k")
            .replace("q", "k")
            .replace("x", "ks")
            .replace("z", "s")
            .replace("y", "i")
        val sb = StringBuilder()
        var prev = '\\u0000'
        for ((idx, ch) in s.withIndex()) {
            if (ch == prev) continue
            if (idx > 0 && ch in "aeiouh") {
                prev = ch
                continue
            }
            sb.append(ch)
            prev = ch
        }
        return sb.toString()
    }

    private class MutablePair(
        val displayName: String,
        val phones: MutableList<PhoneEntry> = mutableListOf()
    )
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/intent/LocalIntentMatcher.kt',
    name: 'LocalIntentMatcher.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'Deterministic 100% offline intent parser & executor supporting natural speech variations, local aliases, ContactResolver safety gating, and Play Protect-safe app launches.',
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
    BLUETOOTH("Bluetooth Settings"),
    SETTINGS("Settings"),
    CLOCK("Clock"),
    PHONE("Phone")
}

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
    data class Volume(val action: VolumeAction) : ParsedIntent("volume_\${action.name.lowercase()}")
    data class Timer(val seconds: Int, val label: String) : ParsedIntent("set_timer")
    data class MathQuery(val expression: String, val formattedAnswer: String) : ParsedIntent("offline_math")
    data class TeachAlias(val spokenAlias: String, val targetName: String) : ParsedIntent("teach_contact_alias")
    data class CallContact(val query: String) : ParsedIntent("call_contact")
    data class SetAlarm(val hour24: Int, val minute: Int, val timeLabel: String) : ParsedIntent("set_alarm")
    data class OpenApp(val target: AppTarget) : ParsedIntent("open_\${target.name.lowercase()}")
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
        val rawNumber: String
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
            .replace(Regex("^(hey\\\\s+alia|hi\\\\s+alia|ok\\\\s+alia|alia)[,\\\\s]*", RegexOption.IGNORE_CASE), "")
            .trim()

        if (cleanedWake.isBlank()) {
            return ParsedIntent.Greeting("Yes, I am listening.")
        }

        // Strip common conversational politeness wrappers ("could you switch on...", "...for me")
        val cleaned = cleanedWake
            .replace(Regex("^(could you|can you|would you|will you|please|kindly)\\\\s+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\\\s+(please|for me|right now|now)$", RegexOption.IGNORE_CASE), "")
            .trim()
            .ifBlank { cleanedWake }

        val lower = cleaned.lowercase(Locale.US)

        // 0. Local nickname teaching ("When I say Chris, I mean Christopher")
        val aliasMatch = Regex(
            """^(?:when(?:ever)?\\s+i\\s+say|if\\s+i\\s+say)\\s+(.+?)\\s*,?\\s*(?:i\\s+mean|call|that\\s+means|use)\\s+(.+)$""",
            RegexOption.IGNORE_CASE
        ).find(cleaned)
        if (aliasMatch != null) {
            val alias = aliasMatch.groupValues[1].trim().trim('"', '\\'')
            val target = aliasMatch.groupValues[2].trim().trim('"', '\\'')
            if (alias.isNotEmpty() && target.isNotEmpty()) {
                return ParsedIntent.TeachAlias(alias, target)
            }
        }

        // 1. Lights / Flashlight / Torch (including natural phrases like "I need some light")
        val mentionsLight = Regex("""\\b(light|lights|flashlight|flashlights|torch|lamp)\\b""").containsMatchIn(lower) ||
            lower.contains("flash light")
        val wantsOn = Regex("""\\b(turn on|switch on|put on|on|enable|open|need|want|give|shine)\\b""").containsMatchIn(lower)
        val wantsOff = Regex("""\\b(turn off|turn of|switch off|switch of|put off|shut off|off|of|disable|kill|close|stop)\\b""").containsMatchIn(lower)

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

        // 5. Timers
        if (lower.contains("timer") || lower.contains("countdown") || lower.contains("remind me in")) {
            val (sec, lbl) = extractTimerDuration(lower)
            return ParsedIntent.Timer(sec, lbl)
        }

        // 6. Phone calls ("Please call Joseph", "Ring Mom for me")
        val callMatch = Regex("""^(?:call|dial|phone|ring)\\s+(?:my\\s+|the\\s+)?(.+)$""", RegexOption.IGNORE_CASE).find(cleaned)
        if (callMatch != null) {
            val query = callMatch.groupValues[1]
                .replace(Regex("\\\\s+(?:please|for me|now)$", RegexOption.IGNORE_CASE), "")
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

        // 8. Apps & Quick Settings
        if (lower.contains("whatsapp business")) return ParsedIntent.OpenApp(AppTarget.WHATSAPP_BUSINESS)
        if (lower.contains("whatsapp")) return ParsedIntent.OpenApp(AppTarget.WHATSAPP)
        if (lower.contains("youtube")) return ParsedIntent.OpenApp(AppTarget.YOUTUBE)
        if (lower.contains("telegram")) return ParsedIntent.OpenApp(AppTarget.TELEGRAM)
        if (lower.contains("chrome") || lower.contains("browser")) return ParsedIntent.OpenApp(AppTarget.CHROME)
        if (lower.contains("camera") || lower.contains("take a photo") || lower.contains("selfie")) return ParsedIntent.OpenApp(AppTarget.CAMERA)
        if (lower.contains("message") || lower.contains("sms") || lower.contains("texts")) return ParsedIntent.OpenApp(AppTarget.MESSAGES)
        if (lower.contains("calculator")) return ParsedIntent.OpenApp(AppTarget.CALCULATOR)
        if (lower.contains("gallery") || lower.contains("photos")) return ParsedIntent.OpenApp(AppTarget.GALLERY)
        if (lower.contains("music")) return ParsedIntent.OpenApp(AppTarget.MUSIC)
        if (lower.contains("wifi") || lower.contains("wi-fi")) return ParsedIntent.OpenApp(AppTarget.WIFI)
        if (lower.contains("bluetooth")) return ParsedIntent.OpenApp(AppTarget.BLUETOOTH)
        if (lower.contains("settings")) return ParsedIntent.OpenApp(AppTarget.SETTINGS)
        if (lower.contains("clock")) return ParsedIntent.OpenApp(AppTarget.CLOCK)
        if (lower == "phone" || lower.contains("open phone") || lower.contains("dialer")) return ParsedIntent.OpenApp(AppTarget.PHONE)

        // 9. Quick offline math
        trySolveOfflineMath(lower)?.let { (expr, ans) ->
            return ParsedIntent.MathQuery(expr, ans)
        }

        // 10. Friendly everyday conversational replies
        if (Regex("""^(hi|hello|hey|good morning|good afternoon|good evening)\\b""").containsMatchIn(lower)) {
            return ParsedIntent.Greeting("Hi! Try \\"Lights on\\", \\"Battery level\\", \\"Set timer for 5 minutes\\", or \\"Call Mom\\".")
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
            AliaServiceState.requestContactsAndCallPermission("call \${option.displayName}")
            return "Please allow Phone access to call \${option.displayName}."
        }
        val callIntent = Intent(Intent.ACTION_CALL).apply {
            data = Uri.parse("tel:\${option.rawNumber}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(callIntent)
        return "Calling \${option.displayName} (\${option.phoneLabel})"
    }

    fun resolveClarificationReply(
        spokenReply: String,
        options: List<ClarificationOption>
    ): ClarificationSelection {
        val lower = spokenReply.trim().lowercase(Locale.US)
        if (lower.isBlank()) return ClarificationSelection.Unrecognized
        if (Regex("""\\b(no|cancel|stop|never mind|abort|wrong)\\b""").containsMatchIn(lower)) {
            return ClarificationSelection.Cancelled
        }
        if (options.size == 1 && Regex("""\\b(yes|yeah|yep|correct|right|confirm|dial)\\b""").containsMatchIn(lower)) {
            return ClarificationSelection.Selected(options[0])
        }
        if (Regex("""\\b(third|3rd|option 3|option three)\\b""").containsMatchIn(lower) && options.size >= 3) {
            return ClarificationSelection.Selected(options[2])
        }
        if (Regex("""\\b(second|2nd|option 2|option two)\\b""").containsMatchIn(lower) && options.size >= 2) {
            return ClarificationSelection.Selected(options[1])
        }
        if ((Regex("""\\b(first|1st|option 1|option one)\\b""").containsMatchIn(lower) || lower == "one") && options.isNotEmpty()) {
            return ClarificationSelection.Selected(options[0])
        }

        // Match distinguishing phone label (e.g. "mobile", "work") or contact token (e.g. "mukasa")
        val scored = options.mapNotNull { opt ->
            val labelHit = opt.phoneLabel.lowercase(Locale.US) in lower
            val nameTokens = opt.displayName.lowercase(Locale.US).split(Regex("\\\\s+"))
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
                ExecutionReport(rawTranscript, "It is \$formatted", parsed.intentLabel, true)
            }
            is ParsedIntent.DateQuery -> {
                val formatted = SimpleDateFormat("EEEE, MMMM d", Locale.getDefault()).format(Date())
                ExecutionReport(rawTranscript, "Today is \$formatted", parsed.intentLabel, true)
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
            is ParsedIntent.Timer -> {
                ExecutionReport(rawTranscript, startTimerIntent(context, parsed.seconds, parsed.label), parsed.intentLabel, true)
            }
            is ParsedIntent.MathQuery -> {
                ExecutionReport(rawTranscript, "The answer is \${parsed.formattedAnswer}", parsed.intentLabel, true)
            }
            is ParsedIntent.TeachAlias -> {
                AliaSettingsStore.saveAlias(context, parsed.spokenAlias, parsed.targetName)
                ExecutionReport(
                    rawTranscript,
                    "Got it. When you say \${parsed.spokenAlias}, I will match \${parsed.targetName}.",
                    parsed.intentLabel,
                    true
                )
            }
            is ParsedIntent.CallContact -> handleCallContact(context, rawTranscript, parsed.query, parsed.intentLabel)
            is ParsedIntent.SetAlarm -> handleSetAlarm(context, rawTranscript, parsed, parsed.intentLabel)
            is ParsedIntent.OpenApp -> {
                val reply = openAppTarget(context, parsed.target)
                ExecutionReport(rawTranscript, reply, parsed.intentLabel, true)
            }
            is ParsedIntent.Greeting -> ExecutionReport(rawTranscript, parsed.reply, parsed.intentLabel, true)
            is ParsedIntent.Unknown -> ExecutionReport(
                rawTranscript,
                "Heard \\"\${parsed.cleanedText}\\" — try \\"Lights on\\", \\"Battery level\\", \\"Set timer for 5 minutes\\", or \\"Call Mom\\".",
                parsed.intentLabel,
                false
            )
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
                "Please allow Contacts & Phone access to call \$nameQuery.",
                intentLabel,
                true
            )
        }

        val contacts = ContactResolver.loadDeviceContacts(context)
        val aliases = AliaSettingsStore.getAliases(context)
        return when (val resolution = ContactResolver.resolve(nameQuery, contacts, aliases)) {
            is ContactResolution.DirectDial -> {
                val callIntent = Intent(Intent.ACTION_CALL).apply {
                    data = Uri.parse("tel:\${resolution.phone.number}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(callIntent)
                ExecutionReport(
                    original,
                    "Calling \${resolution.contact.displayName} (\${resolution.phone.typeLabel})",
                    intentLabel,
                    true
                )
            }
            is ContactResolution.NeedsClarification -> {
                val options = if (resolution.numberChoicesForSingleContact != null) {
                    val contact = resolution.numberChoicesForSingleContact
                    contact.phones.mapIndexed { idx, phone ->
                        ClarificationOption(
                            id = "\${contact.contactId}_\$idx",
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
                    "I could not find a contact matching \\"\$nameQuery\\". Please repeat or teach a nickname.",
                    intentLabel,
                    true
                )
            }
        }
    }

    private fun extractTimerDuration(lower: String): Pair<Int, String> {
        val withDigits = normalizeSpokenNumbers(lower)
        val match = Regex(
            """(\\d+)\\s*(hour|hours|hr|hrs|minute|minutes|min|mins|second|seconds|sec|secs)""",
            RegexOption.IGNORE_CASE
        ).find(withDigits)

        if (match != null) {
            val qty = (match.groupValues[1].toIntOrNull() ?: 1).coerceAtLeast(1)
            val unit = match.groupValues[2].lowercase(Locale.US)
            return when {
                unit.startsWith("hour") || unit.startsWith("hr") -> qty * 3600 to "\$qty hour\${if (qty > 1) "s" else ""}"
                unit.startsWith("min") -> qty * 60 to "\$qty minute\${if (qty > 1) "s" else ""}"
                else -> qty to "\$qty second\${if (qty > 1) "s" else ""}"
            }
        }
        if (lower.contains("half a minute")) return 30 to "30 seconds"
        return 60 to "1 minute"
    }

    private fun parseAlarmTime(lower: String): Triple<Int, Int, String> {
        val withDigits = normalizeSpokenNumbers(lower)
        val match = Regex("""(\\d{1,2}):(\\d{2})\\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\\d{1,2})\\s+(\\d{2})\\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)
            ?: Regex("""(\\d{1,2})\\s*(am|pm)?""", RegexOption.IGNORE_CASE).find(withDigits)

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
        return Triple(h24, m, "\$dispHour:\$dispMin \$dispPeriod")
    }

    internal fun trySolveOfflineMath(lower: String): Pair<String, String>? {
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
            "/" -> if (b == 0.0) return "\$a / \$b" to "cannot divide by zero" else a / b
            else -> return null
        }

        val formatted = if (result % 1.0 == 0.0) {
            result.toLong().toString()
        } else {
            String.format(Locale.US, "%.2f", result).trimEnd('0').trimEnd('.')
        }
        return "\$a \$op \$b" to formatted
    }

    private fun normalizeSpokenNumbers(input: String): String {
        val tokens = input.lowercase(Locale.US).split(Regex("\\\\s+"))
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

    private fun startTimerIntent(context: Context, seconds: Int, label: String): String {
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
            AppTarget.BLUETOOTH -> launchAction(context, Settings.ACTION_BLUETOOTH_SETTINGS, target.displayName)
            AppTarget.SETTINGS -> launchAction(context, Settings.ACTION_SETTINGS, target.displayName)
            AppTarget.CLOCK -> launchAction(context, AlarmClock.ACTION_SHOW_ALARMS, target.displayName)
            AppTarget.PHONE -> launchAction(context, Intent.ACTION_DIAL, target.displayName)
        }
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
            "Alarm set for \${parsed.timeLabel}"
        }.getOrElse {
            "Clock app unavailable to set alarm"
        }
        return ExecutionReport(original, reply, intentLabel, true)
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
      'Foreground voice service with zero-gap pre-roll handoff, Vosk/Android On-Device engine routing, hands-free contact disambiguation follow-up, and live diagnostic telemetry.',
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
import com.alia.assistant.voice.AliaSettingsStore
import com.alia.assistant.voice.AndroidOnDeviceSpeechEngine
import com.alia.assistant.voice.RecognitionCandidate
import com.alia.assistant.voice.RecognitionEngineMode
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
    PROCESSING,
    NEEDS_CLARIFICATION,
    EXECUTING,
    MIC_RECOVERING,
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
        val peakLevel: Float = 0f,
        val agcActive: Boolean = false,
        val micHealthy: Boolean = true,
        val sherpaFramesProcessed: Long = 0L,
        val wakeDetectionCount: Int = 0,
        val lastWakeKeyword: String = "",
        val effectiveThreshold: Float = 0.15f,
        val activeEngineName: String = RecognitionEngineMode.VOSK_GRAMMAR.label,
        val lastCandidates: List<RecognitionCandidate> = emptyList(),
        val selectedIntentLabel: String = "",
        val clarificationPrompt: String = "",
        val clarificationOptions: List<LocalIntentMatcher.ClarificationOption> = emptyList(),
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

class AliaListeningService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var wakeWordEngine: WakeWordEngine
    private lateinit var voskRecognizer: VoskCommandRecognizer
    private lateinit var androidOnDeviceEngine: AndroidOnDeviceSpeechEngine
    private lateinit var wakeFeedbackHelper: WakeFeedbackHelper
    private lateinit var siriOverlay: SiriListeningOverlay
    private var commandWindowJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        wakeFeedbackHelper = WakeFeedbackHelper(applicationContext)
        siriOverlay = SiriListeningOverlay(applicationContext)
        voskRecognizer = VoskCommandRecognizer(applicationContext)
        androidOnDeviceEngine = AndroidOnDeviceSpeechEngine()

        wakeWordEngine = WakeWordEngine(
            context = applicationContext,
            onWakeWordTriggered = { keyword ->
                serviceScope.launch { onWakeWordDetected(keyword) }
            },
            onStatusChanged = { status ->
                AliaServiceState.updateState { it.copy(wakeEngineStatus = status) }
            },
            onAudioLevel = { level ->
                AliaServiceState.updateState { it.copy(micLevel = level) }
            },
            onTelemetry = { telemetry ->
                AliaServiceState.updateState {
                    it.copy(
                        micLevel = telemetry.rmsLevel,
                        peakLevel = telemetry.peakLevel,
                        agcActive = telemetry.agcActive,
                        micHealthy = telemetry.micHealthy,
                        sherpaFramesProcessed = telemetry.sherpaFramesProcessed,
                        wakeDetectionCount = telemetry.wakeDetectionCount,
                        lastWakeKeyword = telemetry.lastWakeKeyword,
                        effectiveThreshold = telemetry.effectiveThreshold
                    )
                }
            },
            onMicRecoveryChanged = { recovering ->
                AliaServiceState.updateState { state ->
                    if (recovering && state.phase == ListeningPhase.WAKE_LISTENING) {
                        state.copy(phase = ListeningPhase.MIC_RECOVERING, micHealthy = false)
                    } else if (!recovering && state.phase == ListeningPhase.MIC_RECOVERING) {
                        state.copy(phase = ListeningPhase.WAKE_LISTENING, micHealthy = true)
                    } else {
                        state.copy(micHealthy = !recovering)
                    }
                }
            }
        )

        AliaServiceState.updateState {
            it.copy(
                stoppedByNotificationSwipe = AliaSettingsStore.wasStoppedByNotificationSwipe(applicationContext),
                effectiveThreshold = AliaSettingsStore.getEffectiveThreshold(applicationContext),
                activeEngineName = resolveActiveEngineDisplayName()
            )
        }

        serviceScope.launch(Dispatchers.IO) {
            voskRecognizer.preloadModel()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_BY_SWIPE -> {
                AliaSettingsStore.setStoppedByNotificationSwipe(applicationContext, true)
                AliaServiceState.updateState {
                    it.copy(
                        isServiceRunning = false,
                        stoppedByNotificationSwipe = true,
                        phase = ListeningPhase.STOPPED,
                        clarificationPrompt = "",
                        clarificationOptions = emptyList()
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
                AliaSettingsStore.setStoppedByNotificationSwipe(applicationContext, false)
                onWakeWordDetected("MANUAL_TEST")
                return START_STICKY
            }

            ACTION_RELOAD_SENSITIVITY -> {
                AliaServiceState.updateState {
                    it.copy(
                        effectiveThreshold = AliaSettingsStore.getEffectiveThreshold(applicationContext),
                        activeEngineName = resolveActiveEngineDisplayName()
                    )
                }
                wakeWordEngine.reloadSensitivity()
                return START_STICKY
            }

            ACTION_RESET_CALIBRATION -> {
                wakeWordEngine.resetTelemetryCounters()
                return START_STICKY
            }

            ACTION_SELECT_CLARIFICATION -> {
                val index = intent.getIntExtra(EXTRA_OPTION_INDEX, -1)
                handleTappedClarification(index)
                return START_STICKY
            }

            ACTION_CANCEL_CLARIFICATION -> {
                cancelPendingClarification()
                return START_STICKY
            }
        }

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

        AliaSettingsStore.setStoppedByNotificationSwipe(applicationContext, false)
        startWakeWordLoop()
        return START_STICKY
    }

    private fun resolveActiveEngineDisplayName(): String {
        val mode = AliaSettingsStore.getEngineMode(applicationContext)
        return when (mode) {
            RecognitionEngineMode.ANDROID_ON_DEVICE ->
                if (androidOnDeviceEngine.isAvailable(applicationContext)) {
                    androidOnDeviceEngine.displayName
                } else {
                    "Vosk Offline (Grammar Fallback)"
                }
            RecognitionEngineMode.VOSK_OPEN -> "Vosk Offline (Open)"
            RecognitionEngineMode.VOSK_GRAMMAR -> "Vosk Offline (Grammar)"
        }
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
        }.getOrElse { false }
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
                phase = ListeningPhase.WAKE_LISTENING,
                activeEngineName = resolveActiveEngineDisplayName()
            )
        }
        wakeWordEngine.start()
    }

    fun onWakeWordDetected(keywordLabel: String = "Wake") {
        if (commandWindowJob?.isActive == true) return

        commandWindowJob = serviceScope.launch {
            val startedMs = System.currentTimeMillis()
            val mode = AliaSettingsStore.getEngineMode(applicationContext)
            val engineLabel = resolveActiveEngineDisplayName()

            wakeWordEngine.markCommandPending()
            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.COMMAND_WINDOW,
                    lastHeardText = "Listening...",
                    lastResponseText = "",
                    activeEngineName = engineLabel,
                    clarificationPrompt = "",
                    clarificationOptions = emptyList()
                )
            }
            updateNotificationText("Alia is listening...")

            val candidates = captureOnceWithSelectedEngine(mode, isFollowUp = false)

            if (candidates.isEmpty()) {
                wakeWordEngine.clearCommandPending()
                val fallbackMsg = "No command heard."
                AliaServiceState.updateState {
                    it.copy(
                        lastHeardText = "No command heard",
                        lastResponseText = fallbackMsg,
                        lastCandidates = emptyList(),
                        selectedIntentLabel = "none"
                    )
                }
                AliaSettingsStore.appendDebugLog(applicationContext, "WAKE=\$keywordLabel ENGINE=\$engineLabel -> (no speech)")
                siriOverlay.showResult("No command heard", fallbackMsg)
                returnToWakeListening()
                return@launch
            }

            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.PROCESSING,
                    lastCandidates = candidates
                )
            }

            val report = LocalIntentMatcher.executeBestMatchDetailed(applicationContext, candidates)
            val latencyMs = System.currentTimeMillis() - startedMs
            AliaSettingsStore.appendDebugLog(
                applicationContext,
                "WAKE=\$keywordLabel ENGINE=\$engineLabel (\${latencyMs}ms) HEARD='\${report.heardText}' INTENT=\${report.intentLabel} ALTS=\${candidates.joinToString(" | ") { it.text }}"
            )

            if (report.clarificationOptions.isNotEmpty()) {
                AliaServiceState.updateState {
                    it.copy(
                        phase = ListeningPhase.NEEDS_CLARIFICATION,
                        lastHeardText = report.heardText,
                        lastResponseText = report.replyText,
                        selectedIntentLabel = report.intentLabel,
                        clarificationPrompt = report.clarificationPrompt,
                        clarificationOptions = report.clarificationOptions
                    )
                }
                siriOverlay.showResult(report.heardText, report.clarificationPrompt)
                wakeFeedbackHelper.speakOffline(report.clarificationPrompt)
                delay(1500L)

                // Listen once for hands-free voice clarification if user hasn't tapped already
                if (AliaServiceState.state.value.clarificationOptions.isNotEmpty()) {
                    val followUp = captureOnceWithSelectedEngine(mode, isFollowUp = true)
                    val activeOptions = AliaServiceState.state.value.clarificationOptions
                    if (followUp.isNotEmpty() && activeOptions.isNotEmpty()) {
                        var handled = false
                        for (cand in followUp) {
                            when (val sel = LocalIntentMatcher.resolveClarificationReply(cand.text, activeOptions)) {
                                is LocalIntentMatcher.ClarificationSelection.Selected -> {
                                    val dialReply = LocalIntentMatcher.dialClarificationOption(applicationContext, sel.option)
                                    finishClarificationState(cand.text, dialReply, "call_clarified")
                                    handled = true
                                    break
                                }
                                is LocalIntentMatcher.ClarificationSelection.Cancelled -> {
                                    finishClarificationState(cand.text, "Call cancelled.", "call_cancelled")
                                    handled = true
                                    break
                                }
                                is LocalIntentMatcher.ClarificationSelection.Unrecognized -> Unit
                            }
                        }
                        if (!handled) {
                            AliaServiceState.updateState {
                                it.copy(lastResponseText = "Tap a contact below to call, or say cancel.")
                            }
                        }
                    }
                }
                returnToWakeListening(keepClarificationCard = AliaServiceState.state.value.clarificationOptions.isNotEmpty())
                return@launch
            }

            AliaServiceState.updateState {
                it.copy(
                    phase = ListeningPhase.EXECUTING,
                    lastHeardText = report.heardText,
                    lastResponseText = report.replyText,
                    selectedIntentLabel = report.intentLabel
                )
            }
            siriOverlay.showResult(report.heardText, report.replyText)
            wakeFeedbackHelper.speakOffline(report.replyText)
            returnToWakeListening()
        }
    }

    private suspend fun captureOnceWithSelectedEngine(
        mode: RecognitionEngineMode,
        isFollowUp: Boolean
    ): List<RecognitionCandidate> {
        val useOnDeviceSystem = mode == RecognitionEngineMode.ANDROID_ON_DEVICE &&
            androidOnDeviceEngine.isAvailable(applicationContext)

        if (useOnDeviceSystem) {
            // Release AudioRecord briefly so system on-device SpeechRecognizer can bind the mic exclusively
            wakeWordEngine.stop()
            if (!isFollowUp) {
                wakeFeedbackHelper.playWakeChimeAndVibrate()
            }
            siriOverlay.showListening(partialText = if (isFollowUp) "Say name, number, or cancel..." else "Say a command...")
            val outcome = androidOnDeviceEngine.recognizeOnce(
                context = applicationContext,
                onPartial = { partial ->
                    serviceScope.launch {
                        AliaServiceState.updateState { it.copy(lastHeardText = partial) }
                        siriOverlay.updateListening(partial)
                    }
                }
            )
            return outcome.candidates
        }

        // Pre-create Vosk session BEFORE chime/overlay so PcmPreRollBuffer replays every syllable cleanly
        val useGrammar = mode != RecognitionEngineMode.VOSK_OPEN
        val session = voskRecognizer.createSession(useGrammar = useGrammar) { partial ->
            serviceScope.launch {
                AliaServiceState.updateState { it.copy(lastHeardText = partial) }
                siriOverlay.updateListening(partialText = partial)
            }
        }

        if (!isFollowUp) {
            wakeFeedbackHelper.playWakeChimeAndVibrate()
        }
        siriOverlay.showListening(partialText = if (isFollowUp) "Say choice or tap on screen..." else "Say a command...")

        return if (session != null) {
            try {
                wakeWordEngine.captureCommandWithOpenMic(
                    session = session,
                    chimeGuardMs = 0L,
                    replayPreRoll = !isFollowUp
                )
            } finally {
                session.close()
            }
        } else {
            emptyList()
        }
    }

    private fun handleTappedClarification(index: Int) {
        val options = AliaServiceState.state.value.clarificationOptions
        val selected = options.getOrNull(index) ?: return
        val reply = LocalIntentMatcher.dialClarificationOption(applicationContext, selected)
        finishClarificationState("Selected \${selected.displayName}", reply, "call_clarified")
    }

    private fun cancelPendingClarification() {
        finishClarificationState("Cancelled", "Call cancelled.", "call_cancelled")
    }

    private fun finishClarificationState(heard: String, reply: String, intentLabel: String) {
        AliaServiceState.updateState {
            it.copy(
                lastHeardText = heard,
                lastResponseText = reply,
                selectedIntentLabel = intentLabel,
                clarificationPrompt = "",
                clarificationOptions = emptyList()
            )
        }
        siriOverlay.showResult(heard, reply)
        wakeFeedbackHelper.speakOffline(reply)
    }

    private fun returnToWakeListening(keepClarificationCard: Boolean = false) {
        wakeWordEngine.clearCommandPending()
        if (wakeWordEngine.isLoopActive()) {
            updateNotificationText("Alia is listening... Tap to open")
            AliaServiceState.updateState {
                it.copy(
                    isServiceRunning = true,
                    phase = if (keepClarificationCard) ListeningPhase.NEEDS_CLARIFICATION else ListeningPhase.WAKE_LISTENING
                )
            }
        } else if (!AliaServiceState.state.value.stoppedByNotificationSwipe) {
            startWakeWordLoop()
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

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
        private const val ACTION_RELOAD_SENSITIVITY = "com.alia.assistant.RELOAD_SENSITIVITY"
        private const val ACTION_RESET_CALIBRATION = "com.alia.assistant.RESET_CALIBRATION"
        private const val ACTION_SELECT_CLARIFICATION = "com.alia.assistant.SELECT_CLARIFICATION"
        private const val ACTION_CANCEL_CLARIFICATION = "com.alia.assistant.CANCEL_CLARIFICATION"
        private const val EXTRA_OPTION_INDEX = "option_index"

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

        fun reloadSensitivity(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_RELOAD_SENSITIVITY
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun resetCalibrationCounters(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_RESET_CALIBRATION
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun selectClarificationOption(context: Context, index: Int) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_SELECT_CLARIFICATION
                    putExtra(EXTRA_OPTION_INDEX, index)
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun cancelClarification(context: Context) {
            runCatching {
                val intent = Intent(context, AliaListeningService::class.java).apply {
                    action = ACTION_CANCEL_CLARIFICATION
                }
                ContextCompat.startForegroundService(context, intent)
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/alia/assistant/service/AliaBootReceiver.kt',
    name: 'AliaBootReceiver.kt',
    category: 'kotlin',
    language: 'kotlin',
    summary:
      'BroadcastReceiver resuming AliaListeningService after device reboot or app update when microphone permission is granted.',
    content: `package com.alia.assistant.service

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
`,
  },
];
