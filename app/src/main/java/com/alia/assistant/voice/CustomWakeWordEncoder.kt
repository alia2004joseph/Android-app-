package com.alia.assistant.voice

import java.util.Locale

sealed class WakeWordEncodeResult {
    data class Success(
        val normalizedPhrase: String,
        val tokens: List<String>,
        val keywordsLine: String,
        val warning: String? = null
    ) : WakeWordEncodeResult()

    data class Invalid(val reason: String) : WakeWordEncodeResult()
}

/**
 * Pure Kotlin/JVM offline SentencePiece unigram tokenizer reading the plain-text
 * `bpe_pieces.txt` (`<piece>\t<score>`) exported during CI builds.
 */
object CustomWakeWordEncoder {
    private const val SPACE_SYMBOL = '▁'
    private const val MIN_LETTERS = 4
    private const val MAX_WORDS = 4

    fun normalizePhrase(raw: String): String =
        raw.uppercase(Locale.US)
            .replace(Regex("[^A-Z\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

    fun parsePieceScores(rawText: String): Map<String, Float> {
        val map = LinkedHashMap<String, Float>()
        rawText.lineSequence().forEach { line ->
            val trimmed = line.trimEnd('\r', '\n')
            if (trimmed.isBlank()) return@forEach
            val tabIdx = trimmed.indexOf('\t')
            if (tabIdx <= 0) return@forEach
            val piece = trimmed.substring(0, tabIdx)
            val score = trimmed.substring(tabIdx + 1).toFloatOrNull() ?: return@forEach
            map[piece] = score
        }
        return map
    }

    fun encode(
        rawPhrase: String,
        pieceScores: Map<String, Float>,
        validTokens: Set<String> = pieceScores.keys
    ): WakeWordEncodeResult {
        val normalized = normalizePhrase(rawPhrase)
        val letterCount = normalized.count { it in 'A'..'Z' }
        val words = normalized.split(" ").filter { it.isNotBlank() }

        if (normalized.isEmpty()) {
            return WakeWordEncodeResult.Invalid("Enter a wake phrase using English letters.")
        }
        if (letterCount < MIN_LETTERS) {
            return WakeWordEncodeResult.Invalid("Use at least 4 letters so Alia doesn't trigger accidentally.")
        }
        if (words.size > MAX_WORDS) {
            return WakeWordEncodeResult.Invalid("Keep your wake phrase to 4 words or fewer.")
        }
        if (pieceScores.isEmpty()) {
            return WakeWordEncodeResult.Invalid("Offline wake vocabulary table is missing on this build.")
        }

        val tokens = mutableListOf<String>()
        for (word in words) {
            val encodedWord = encodePieceSequence("$SPACE_SYMBOL$word", pieceScores, validTokens)
                ?: return WakeWordEncodeResult.Invalid(
                    "Could not encode \"$word\" with the offline wake model. Try simpler English spelling."
                )
            tokens.addAll(encodedWord)
        }

        val tag = "@" + words.joinToString("_")
        val scoreWeight = if (words.size == 1) "1.7" else "2.0"
        val warning = if (letterCount <= 4) {
            "Short wake phrase—use Balanced or Noisy Space sensitivity to reduce false triggers."
        } else null

        return WakeWordEncodeResult.Success(
            normalizedPhrase = normalized,
            tokens = tokens,
            keywordsLine = "${tokens.joinToString(" ")} :$scoreWeight $tag",
            warning = warning
        )
    }

    private fun encodePieceSequence(
        text: String,
        pieceScores: Map<String, Float>,
        validTokens: Set<String>
    ): List<String>? {
        val n = text.length
        if (n == 0) return emptyList()

        val bestScore = FloatArray(n + 1) { Float.NEGATIVE_INFINITY }
        val prevIndex = IntArray(n + 1) { -1 }
        val chosenPiece = arrayOfNulls<String>(n + 1)
        bestScore[0] = 0f

        for (i in 0 until n) {
            if (bestScore[i].isInfinite() && bestScore[i] < 0f) continue
            val maxLen = minOf(16, n - i)
            for (len in 1..maxLen) {
                val sub = text.substring(i, i + len)
                val pieceScore = pieceScores[sub] ?: continue
                if (sub !in validTokens) continue
                val candidate = bestScore[i] + pieceScore
                if (candidate > bestScore[i + len]) {
                    bestScore[i + len] = candidate
                    prevIndex[i + len] = i
                    chosenPiece[i + len] = sub
                }
            }
        }

        if (prevIndex[n] == -1) return null

        val result = mutableListOf<String>()
        var cursor = n
        while (cursor > 0) {
            val piece = chosenPiece[cursor] ?: return null
            result.add(piece)
            cursor = prevIndex[cursor]
        }
        result.reverse()
        return result
    }
}
