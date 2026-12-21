package com.alia.assistant.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CustomWakeWordEncoderTest {

    private val samplePieces = mapOf(
        "▁HEY" to -1.2f,
        "▁MA" to -2.0f,
        "YA" to -1.8f,
        "▁MAYA" to -0.9f,
        "▁N" to -3.0f,
        "O" to -3.0f,
        "V" to -3.0f,
        "A" to -3.0f,
        "▁NO" to -1.5f,
        "VA" to -1.4f
    )

    @Test
    fun rejectsEmptyShortAndTooManyWords() {
        assertTrue(CustomWakeWordEncoder.encode("", samplePieces) is WakeWordEncodeResult.Invalid)
        assertTrue(CustomWakeWordEncoder.encode("Hi", samplePieces) is WakeWordEncodeResult.Invalid)
        assertTrue(CustomWakeWordEncoder.encode("hey one two three four", samplePieces) is WakeWordEncodeResult.Invalid)
    }

    @Test
    fun selectsHighestScoreViterbiPieces() {
        val result = CustomWakeWordEncoder.encode("Hey Maya", samplePieces)
        assertTrue(result is WakeWordEncodeResult.Success)
        val ok = result as WakeWordEncodeResult.Success
        assertEquals(listOf("▁HEY", "▁MAYA"), ok.tokens)
        assertTrue(ok.keywordsLine.contains("@HEY_MAYA"))
    }

    @Test
    fun rejectsUnencodableCharactersOrUnknownWord() {
        val result = CustomWakeWordEncoder.encode("Hey Zebra", samplePieces)
        assertTrue(result is WakeWordEncodeResult.Invalid)
    }

    @Test
    fun emitsWarningForFourLetterPhrase() {
        val result = CustomWakeWordEncoder.encode("Nova", samplePieces)
        assertTrue(result is WakeWordEncodeResult.Success)
        val ok = result as WakeWordEncodeResult.Success
        assertEquals(listOf("▁NO", "VA"), ok.tokens)
        assertTrue(!ok.warning.isNullOrBlank())
    }
}
