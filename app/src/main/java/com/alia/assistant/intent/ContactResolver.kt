package com.alia.assistant.intent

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
                    prompt = "${top.contact.displayName} has ${top.contact.phones.size} numbers. Which one: ${top.contact.phones.joinToString(", ") { it.typeLabel }}?",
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
            "Did you mean $names?"
        } else {
            "Did you mean ${top.contact.displayName}? Say yes or no."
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
        return "$prefix••• $suffix"
    }

    fun normalizeName(input: String): String =
        input.lowercase(Locale.US)
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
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
        var prev = '\u0000'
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
