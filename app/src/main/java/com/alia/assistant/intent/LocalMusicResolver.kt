package com.alia.assistant.intent

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import java.util.Locale
import kotlin.math.max

data class MusicTrack(
    val id: Long,
    val title: String,
    val artist: String,
    val album: String,
    val contentUri: String,
    val durationMs: Long
)

data class MusicMatchCandidate(
    val track: MusicTrack,
    val score: Float,
    val matchedVia: String
)

sealed class MusicResolution {
    data class DirectPlay(
        val track: MusicTrack,
        val queue: List<MusicTrack>,
        val startIndex: Int,
        val score: Float,
        val reason: String
    ) : MusicResolution()

    data class NeedsClarification(
        val query: String,
        val prompt: String,
        val candidates: List<MusicMatchCandidate>
    ) : MusicResolution()

    data class NoMatch(val query: String) : MusicResolution()
}

/**
 * Pure local MediaStore audio resolver. Song metadata never leaves the phone.
 * Scoring functions are pure Kotlin/JVM for unit testing.
 */
object LocalMusicResolver {

    const val AUTO_PLAY_MIN_SCORE = 0.74f
    const val AUTO_PLAY_MIN_MARGIN = 0.12f
    const val CLARIFY_MIN_SCORE = 0.52f
    private const val CACHE_TTL_MS = 60_000L

    @Volatile
    private var cachedTracks: List<MusicTrack> = emptyList()

    @Volatile
    private var lastCacheMs: Long = 0L

    fun hasAudioPermission(context: Context): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
    }

    fun loadLocalSongs(context: Context, forceRefresh: Boolean = false): List<MusicTrack> {
        if (!hasAudioPermission(context)) return emptyList()
        val now = System.currentTimeMillis()
        val existing = cachedTracks
        if (!forceRefresh && existing.isNotEmpty() && (now - lastCacheMs) < CACHE_TTL_MS) {
            return existing
        }

        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION
        )
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
        val sortOrder = "${MediaStore.Audio.Media.TITLE} ASC"
        val list = mutableListOf<MusicTrack>()

        runCatching {
            context.contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection,
                null,
                sortOrder
            )?.use { cursor ->
                val idIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val durIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)

                while (cursor.moveToNext() && list.size < 600) {
                    val id = cursor.getLong(idIdx)
                    val title = cursor.getString(titleIdx)?.trim().orEmpty()
                    if (title.isEmpty()) continue
                    val rawArtist = cursor.getString(artistIdx)?.trim().orEmpty()
                    val artist = if (rawArtist.isEmpty() || rawArtist == "<unknown>") "Unknown Artist" else rawArtist
                    val album = cursor.getString(albumIdx)?.trim().orEmpty()
                    val duration = cursor.getLong(durIdx).coerceAtLeast(0L)
                    if (duration in 1L..4_999L) continue // Skip tiny notification/UI sounds
                    val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id).toString()
                    list.add(MusicTrack(id, title, artist, album, uri, duration))
                }
            }
        }

        cachedTracks = list
        lastCacheMs = now
        return list
    }

    fun getCachedGrammarTokens(context: Context, maxTokens: Int = 120): List<String> {
        if (!hasAudioPermission(context)) return emptyList()
        val tracks = if (cachedTracks.isNotEmpty()) cachedTracks else loadLocalSongs(context)
        val tokens = linkedSetOf<String>()
        for (track in tracks) {
            val combined = "${track.title} ${track.artist}".lowercase(Locale.US)
            for (part in combined.split(Regex("\\s+"))) {
                val clean = part.replace(Regex("[^a-z']"), "")
                if (clean.length >= 2) {
                    tokens.add(clean)
                    if (tokens.size >= maxTokens) return tokens.toList()
                }
            }
        }
        return tokens.toList()
    }

    fun resolve(rawQuery: String, tracks: List<MusicTrack>): MusicResolution {
        val cleanQuery = ContactResolver.normalizeName(rawQuery)
        if (cleanQuery.isBlank() || tracks.isEmpty()) {
            return MusicResolution.NoMatch(rawQuery.trim())
        }

        val ranked = scoreAndRankCandidates(cleanQuery, tracks)
        if (ranked.isEmpty() || ranked.first().score < CLARIFY_MIN_SCORE) {
            return MusicResolution.NoMatch(rawQuery.trim())
        }

        val top = ranked.first()
        val second = ranked.getOrNull(1)
        val marginOk = second == null || (top.score - second.score) >= AUTO_PLAY_MIN_MARGIN

        if (top.score >= AUTO_PLAY_MIN_SCORE && marginOk) {
            val orderedQueue = ranked.map { it.track }
                .plus(tracks.filterNot { t -> ranked.any { it.track.id == t.id } })
            return MusicResolution.DirectPlay(
                track = top.track,
                queue = orderedQueue,
                startIndex = 0,
                score = top.score,
                reason = top.matchedVia
            )
        }

        val close = ranked
            .filter { it.score >= CLARIFY_MIN_SCORE && (top.score - it.score) <= 0.16f }
            .take(3)
            .ifEmpty { listOf(top) }

        val prompt = if (close.size >= 2) {
            val names = close.take(2).joinToString(" or ") { it.track.title }
            "Did you mean $names?"
        } else {
            "Did you mean ${top.track.title} by ${top.track.artist}?"
        }

        return MusicResolution.NeedsClarification(
            query = rawQuery.trim(),
            prompt = prompt,
            candidates = close
        )
    }

    fun scoreAndRankCandidates(rawQuery: String, tracks: List<MusicTrack>): List<MusicMatchCandidate> {
        val query = ContactResolver.normalizeName(rawQuery)
        if (query.isBlank()) return emptyList()

        return tracks.mapNotNull { track ->
            val scored = scoreSingleTrack(query, track)
            if (scored.score > 0f) scored else null
        }.sortedByDescending { it.score }
    }

    private fun scoreSingleTrack(query: String, track: MusicTrack): MusicMatchCandidate {
        val titleNorm = ContactResolver.normalizeName(track.title)
        val artistNorm = ContactResolver.normalizeName(track.artist)
        val combinedNorm = "$titleNorm $artistNorm".trim()

        var bestScore = 0f
        var bestReason = "fuzzy"

        fun consider(score: Float, reason: String) {
            if (score > bestScore) {
                bestScore = score
                bestReason = reason
            }
        }

        if (query == titleNorm) consider(1.0f, "exact title")
        if (query == artistNorm && artistNorm != "unknown artist") consider(0.88f, "exact artist")
        if (query == combinedNorm) consider(0.98f, "exact title and artist")

        if (titleNorm.startsWith(query) && query.length >= 3) consider(0.84f, "title prefix")
        else if (titleNorm.contains(query) && query.length >= 3) consider(0.76f, "title match")

        if (artistNorm != "unknown artist" && artistNorm.contains(query) && query.length >= 3) {
            consider(0.78f, "artist match")
        }

        val queryTokens = query.split(" ").filter { it.isNotBlank() }
        val titleTokens = titleNorm.split(" ").filter { it.isNotBlank() }
        val combinedTokens = combinedNorm.split(" ").filter { it.isNotBlank() }

        if (queryTokens.isNotEmpty() && titleTokens.isNotEmpty()) {
            val titleHits = queryTokens.count { qt ->
                titleTokens.any { tt -> tt == qt || (qt.length >= 3 && ContactResolver.stringSimilarity(qt, tt) >= 0.84f) }
            }
            if (titleHits > 0) {
                val ratio = titleHits.toFloat() / max(queryTokens.size, titleTokens.size).toFloat()
                val cov = titleHits.toFloat() / queryTokens.size.toFloat()
                consider(0.60f + (ratio * 0.20f) + (cov * 0.14f), "title tokens")
            }
        }

        if (queryTokens.isNotEmpty() && combinedTokens.isNotEmpty()) {
            val combinedHits = queryTokens.count { qt ->
                combinedTokens.any { ct -> ct == qt || (qt.length >= 3 && ContactResolver.stringSimilarity(qt, ct) >= 0.84f) }
            }
            if (combinedHits == queryTokens.size && queryTokens.size >= 2) {
                consider(0.86f, "title+artist tokens")
            }
        }

        val titleSim = ContactResolver.stringSimilarity(query, titleNorm)
        if (titleSim >= 0.68f) consider(titleSim * 0.92f, "fuzzy title")

        val qPh = ContactResolver.phoneticKey(query)
        val tPh = ContactResolver.phoneticKey(titleNorm)
        if (qPh.isNotEmpty() && tPh.isNotEmpty() && qPh == tPh) {
            consider(0.80f, "phonetic title")
        }

        return MusicMatchCandidate(track, bestScore.coerceIn(0f, 1f), bestReason)
    }
}
