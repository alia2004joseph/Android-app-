package com.alia.assistant.intent

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import com.alia.assistant.voice.AppAlias
import java.util.Locale
import kotlin.math.max

data class InstalledAppEntry(
    val packageName: String,
    val displayName: String
)

data class AppMatchCandidate(
    val app: InstalledAppEntry,
    val score: Float,
    val matchedVia: String
)

sealed class AppResolution {
    data class DirectOpen(
        val app: InstalledAppEntry,
        val score: Float,
        val reason: String
    ) : AppResolution()

    data class NeedsClarification(
        val query: String,
        val prompt: String,
        val candidates: List<AppMatchCandidate>
    ) : AppResolution()

    data class NoMatch(val query: String) : AppResolution()
}

/**
 * 100% local installed-app resolver. Uses Android 11+ <queries> MAIN/LAUNCHER
 * visibility (never QUERY_ALL_PACKAGES) and caches launchable apps in memory.
 *
 * Scoring functions (resolve, scoreAndRankCandidates) are pure Kotlin/JVM so they
 * can be unit-tested without Android framework stubs.
 */
object InstalledAppResolver {

    const val AUTO_OPEN_MIN_SCORE = 0.78f
    const val AUTO_OPEN_MIN_MARGIN = 0.14f
    const val CLARIFY_MIN_SCORE = 0.56f
    private const val CACHE_TTL_MS = 60_000L

    @Volatile
    private var cachedApps: List<InstalledAppEntry> = emptyList()

    @Volatile
    private var lastCacheMs: Long = 0L

    /**
     * Built-in phonetic mishearing aliases tailored for the compact 40 MB Vosk model
     * where brand names like "WhatsApp" are out-of-vocabulary and decoded as "what's up".
     */
    internal val BUILTIN_APP_ALIASES: Map<String, String> = mapOf(
        "what s up" to "whatsapp",
        "whats up" to "whatsapp",
        "what app" to "whatsapp",
        "whats app" to "whatsapp",
        "what stop" to "whatsapp",
        "watts app" to "whatsapp",
        "was up" to "whatsapp",
        "what sap" to "whatsapp",
        "watsapp" to "whatsapp",
        "what s app" to "whatsapp",
        "what s up business" to "whatsapp business",
        "whats up business" to "whatsapp business",
        "business whatsapp" to "whatsapp business",
        "whatsapp biz" to "whatsapp business",
        "what app business" to "whatsapp business",
        "you tube" to "youtube",
        "u tube" to "youtube",
        "yu tube" to "youtube",
        "tele gram" to "telegram",
        "tell a gram" to "telegram",
        "tele glam" to "telegram",
        "tick tock" to "tiktok",
        "tik tok" to "tiktok",
        "tick talk" to "tiktok",
        "face book" to "facebook",
        "fb" to "facebook",
        "insta gram" to "instagram",
        "insta" to "instagram",
        "google chrome" to "chrome",
        "web browser" to "chrome",
        "browser" to "chrome",
        "setting" to "settings",
        "phone settings" to "settings",
        "system settings" to "settings",
        "sms" to "messages",
        "text messages" to "messages",
        "texts" to "messages",
        "messaging" to "messages",
        "calc" to "calculator",
        "math app" to "calculator",
        "photos" to "gallery",
        "pictures" to "gallery",
        "music player" to "music",
        "songs" to "music",
        "dialer" to "phone",
        "cam" to "camera"
    )

    fun loadInstalledApps(context: Context, forceRefresh: Boolean = false): List<InstalledAppEntry> {
        val now = System.currentTimeMillis()
        val existing = cachedApps
        if (!forceRefresh && existing.isNotEmpty() && (now - lastCacheMs) < CACHE_TTL_MS) {
            return existing
        }

        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val resolved = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(intent, 0)
            }
        }.getOrDefault(emptyList())

        val dedup = linkedMapOf<String, InstalledAppEntry>()
        for (info in resolved) {
            val pkg = info.activityInfo?.packageName?.trim().orEmpty()
            if (pkg.isEmpty() || pkg == context.packageName) continue
            val label = runCatching { info.loadLabel(pm)?.toString()?.trim() }
                .getOrNull()
                .orEmpty()
            if (label.isNotEmpty() && pkg !in dedup) {
                dedup[pkg] = InstalledAppEntry(packageName = pkg, displayName = label)
            }
        }

        val list = dedup.values.sortedBy { it.displayName.lowercase(Locale.US) }
        cachedApps = list
        lastCacheMs = now
        return list
    }

    fun getCachedGrammarTokens(context: Context, maxTokens: Int = 160): List<String> {
        val apps = if (cachedApps.isNotEmpty()) cachedApps else loadInstalledApps(context)
        val tokens = linkedSetOf<String>()
        for (app in apps) {
            val parts = app.displayName.lowercase(Locale.US).split(Regex("\\s+"))
            for (part in parts) {
                val clean = part.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) {
                    tokens.add(clean)
                    if (tokens.size >= maxTokens) return tokens.toList()
                }
            }
        }
        return tokens.toList()
    }

    fun resolve(
        rawQuery: String,
        apps: List<InstalledAppEntry>,
        aliases: List<AppAlias> = emptyList()
    ): AppResolution {
        val cleanQuery = ContactResolver.normalizeName(rawQuery)
        if (cleanQuery.isBlank() || apps.isEmpty()) {
            return AppResolution.NoMatch(rawQuery.trim())
        }

        val ranked = scoreAndRankCandidates(cleanQuery, apps, aliases)
        if (ranked.isEmpty() || ranked.first().score < CLARIFY_MIN_SCORE) {
            return AppResolution.NoMatch(rawQuery.trim())
        }

        val top = ranked.first()
        val second = ranked.getOrNull(1)
        val marginOk = second == null || (top.score - second.score) >= AUTO_OPEN_MIN_MARGIN

        if (top.score >= AUTO_OPEN_MIN_SCORE && marginOk) {
            return AppResolution.DirectOpen(
                app = top.app,
                score = top.score,
                reason = top.matchedVia
            )
        }

        val close = ranked
            .filter { it.score >= CLARIFY_MIN_SCORE && (top.score - it.score) <= 0.16f }
            .take(3)
            .ifEmpty { listOf(top) }

        val prompt = if (close.size >= 2) {
            val names = close.take(2).joinToString(" or ") { it.app.displayName }
            "Did you mean $names?"
        } else {
            "Did you mean ${top.app.displayName}?"
        }

        return AppResolution.NeedsClarification(
            query = rawQuery.trim(),
            prompt = prompt,
            candidates = close
        )
    }

    fun scoreAndRankCandidates(
        rawQuery: String,
        apps: List<InstalledAppEntry>,
        aliases: List<AppAlias> = emptyList()
    ): List<AppMatchCandidate> {
        val normalizedQuery = ContactResolver.normalizeName(rawQuery)
        if (normalizedQuery.isBlank()) return emptyList()

        // 1. User-taught local aliases (highest priority)
        val customTargets = aliases.mapNotNull { alias ->
            val aliasNorm = ContactResolver.normalizeName(alias.spokenAlias)
            if (aliasNorm.isEmpty()) null
            else {
                val sim = ContactResolver.stringSimilarity(normalizedQuery, aliasNorm)
                if (aliasNorm == normalizedQuery || sim >= 0.84f) {
                    val weight = if (aliasNorm == normalizedQuery) 0.99f else 0.92f * sim
                    Triple(ContactResolver.normalizeName(alias.targetAppName), alias.packageName.trim(), weight)
                } else null
            }
        }

        // 2. Built-in mishearing/phonetic aliases
        val builtinTargets = mutableListOf<Pair<String, Float>>()
        val directBuiltin = BUILTIN_APP_ALIASES[normalizedQuery]
        if (directBuiltin != null) {
            builtinTargets.add(directBuiltin to 0.97f)
        } else {
            for ((spoken, target) in BUILTIN_APP_ALIASES) {
                val sim = ContactResolver.stringSimilarity(normalizedQuery, spoken)
                if (sim >= 0.86f && spoken.length >= 4) {
                    builtinTargets.add(target to (0.91f * sim))
                }
            }
        }

        return apps.mapNotNull { app ->
            val scored = scoreSingleApp(normalizedQuery, app, customTargets, builtinTargets)
            if (scored.score > 0f) scored else null
        }.sortedByDescending { it.score }
    }

    private fun scoreSingleApp(
        query: String,
        app: InstalledAppEntry,
        customTargets: List<Triple<String, String, Float>>,
        builtinTargets: List<Pair<String, Float>>
    ): AppMatchCandidate {
        val appNorm = ContactResolver.normalizeName(app.displayName)
        if (appNorm.isEmpty()) return AppMatchCandidate(app, 0f, "empty")

        var bestScore = 0f
        var bestReason = "fuzzy"

        fun consider(score: Float, reason: String) {
            if (score > bestScore) {
                bestScore = score
                bestReason = reason
            }
        }

        // Custom user aliases
        for ((targetNorm, pkg, weight) in customTargets) {
            if (pkg.isNotEmpty() && pkg.equals(app.packageName, ignoreCase = true)) {
                consider(weight, "saved app alias")
            } else if (targetNorm == appNorm) {
                consider(weight, "saved app alias")
            } else if (targetNorm.isNotEmpty() && appNorm.startsWith(targetNorm)) {
                consider((weight - 0.16f).coerceAtLeast(0f), "saved app alias")
            } else if (targetNorm.isNotEmpty() && ContactResolver.stringSimilarity(targetNorm, appNorm) >= 0.82f) {
                consider((weight * 0.90f).coerceAtMost(0.93f), "saved app alias")
            }
        }

        // Built-in phonetic mishearing aliases (exact target strongly beats prefix like "WhatsApp Business")
        for ((targetNorm, weight) in builtinTargets) {
            if (appNorm == targetNorm) {
                consider(weight, "phonetic alias")
            } else if (appNorm.startsWith(targetNorm) || appNorm.contains(targetNorm)) {
                consider((weight - 0.23f).coerceAtLeast(0f), "phonetic alias partial")
            }
        }

        // Exact normalized name match
        if (query == appNorm) {
            consider(1.0f, "exact")
        }

        val queryTokens = query.split(" ").filter { it.isNotBlank() }
        val appTokens = appNorm.split(" ").filter { it.isNotBlank() }

        // Token overlap
        if (queryTokens.size == 1 && appTokens.contains(queryTokens[0])) {
            val isFirst = appTokens.firstOrNull() == queryTokens[0]
            consider(if (isFirst) 0.80f else 0.75f, "token match")
        } else if (queryTokens.isNotEmpty() && appTokens.isNotEmpty()) {
            val hits = queryTokens.count { qt ->
                appTokens.any { at -> at == qt || (qt.length >= 3 && ContactResolver.stringSimilarity(qt, at) >= 0.84f) }
            }
            if (hits > 0) {
                val ratio = hits.toFloat() / max(queryTokens.size, appTokens.size).toFloat()
                val coverage = hits.toFloat() / queryTokens.size.toFloat()
                consider(0.62f + (ratio * 0.18f) + (coverage * 0.10f), "token overlap")
            }
        }

        // Prefix & substring match
        if (appNorm.startsWith(query) && query.length >= 3) {
            consider(0.76f, "prefix")
        } else if (appNorm.contains(query) && query.length >= 3) {
            consider(0.68f, "partial")
        }

        // Full & token edit-distance / Jaro-Winkler similarity
        val fullSim = ContactResolver.stringSimilarity(query, appNorm)
        if (fullSim >= 0.68f) {
            consider(fullSim * 0.90f, "fuzzy similarity")
        }
        val compactQuery = query.replace(" ", "")
        val compactApp = appNorm.replace(" ", "")
        if (compactQuery.length >= 4 && compactApp.length >= 4) {
            val compactSim = ContactResolver.stringSimilarity(compactQuery, compactApp)
            if (compactSim >= 0.74f) {
                consider(compactSim * 0.92f, "compact fuzzy")
            }
        }

        // Phonetic key similarity
        val qPh = ContactResolver.phoneticKey(query)
        val aPh = ContactResolver.phoneticKey(appNorm)
        if (qPh.isNotEmpty() && aPh.isNotEmpty()) {
            if (qPh == aPh) {
                consider(0.82f, "phonetic exact")
            } else if (qPh.length >= 3 && aPh.length >= 3 && ContactResolver.levenshteinDistance(qPh, aPh) <= 1) {
                consider(0.74f, "phonetic near")
            }
        }

        return AppMatchCandidate(app, bestScore.coerceIn(0f, 1f), bestReason)
    }

    fun knownBareAppWords(): Set<String> = KNOWN_BARE_APP_WORDS

    private val KNOWN_BARE_APP_WORDS = setOf(
        "whatsapp", "what's up", "whats up", "what app", "whats app", "what stop", "watts app",
        "whatsapp business", "what's up business", "youtube", "you tube", "telegram", "tele gram",
        "tiktok", "tick tock", "tik tok", "facebook", "face book", "instagram", "insta gram",
        "chrome", "browser", "camera", "messages", "sms", "texts", "calculator", "gallery",
        "photos", "music", "wifi", "wi-fi", "bluetooth", "settings", "clock", "dialer", "phone"
    )
}
