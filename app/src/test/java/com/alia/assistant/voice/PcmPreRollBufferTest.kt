package com.alia.assistant.voice

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class PcmPreRollBufferTest {

    @Test
    fun extractsExactSamplesAcrossWraparound() {
        val buf = PcmPreRollBuffer(capacitySamples = 8)
        buf.append(shortArrayOf(1, 2, 3, 4, 5))
        val mark = buf.currentCursor()
        buf.append(shortArrayOf(6, 7, 8, 9, 10))

        assertArrayEquals(shortArrayOf(6, 7, 8, 9, 10), buf.extractSince(mark))
    }

    @Test
    fun clampsStartCursorWhenOlderSamplesOverwritten() {
        val buf = PcmPreRollBuffer(capacitySamples = 4)
        val start = buf.currentCursor()
        buf.append(shortArrayOf(10, 20, 30, 40, 50, 60))

        assertArrayEquals(shortArrayOf(30, 40, 50, 60), buf.extractSince(start))
    }

    @Test
    fun clearResetsAvailableSamples() {
        val buf = PcmPreRollBuffer(capacitySamples = 6)
        buf.append(shortArrayOf(1, 2, 3))
        buf.clear()
        assertEquals(0, buf.extractSince(0L).size)
    }
}
