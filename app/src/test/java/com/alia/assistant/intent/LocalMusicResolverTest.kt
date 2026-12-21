package com.alia.assistant.intent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalMusicResolverTest {

    private val library = listOf(
        MusicTrack(1L, "Kampala Rain", "Eddy Kenzo", "Roots", "content://media/external/audio/media/1", 210_000L),
        MusicTrack(2L, "Morning Star", "Sheebah", "Queen", "content://media/external/audio/media/2", 198_000L),
        MusicTrack(3L, "City Lights", "Azawi", "African Music", "content://media/external/audio/media/3", 205_000L),
        MusicTrack(4L, "City Nights", "Azawi", "African Music", "content://media/external/audio/media/4", 202_000L),
        MusicTrack(5L, "Sitya Loss", "Eddy Kenzo", "Sitya", "content://media/external/audio/media/5", 224_000L)
    )

    @Test
    fun exactTitlePlaysDirectly() {
        val res = LocalMusicResolver.resolve("Morning Star", library)
        assertTrue(res is MusicResolution.DirectPlay)
        val play = res as MusicResolution.DirectPlay
        assertEquals("Morning Star", play.track.title)
    }

    @Test
    fun fuzzyMisheardTitleStillMatches() {
        val res = LocalMusicResolver.resolve("Kampalla Rain", library)
        assertTrue(res is MusicResolution.DirectPlay || res is MusicResolution.NeedsClarification)
    }

    @Test
    fun artistWithMultipleSongsReturnsClarification() {
        val res = LocalMusicResolver.resolve("Eddy Kenzo", library)
        assertTrue(res is MusicResolution.NeedsClarification)
        val clar = res as MusicResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun closeTieAsksUserInsteadOfGuessing() {
        val res = LocalMusicResolver.resolve("City", library)
        assertTrue(res is MusicResolution.NeedsClarification)
        val clar = res as MusicResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun unknownSongReturnsNoMatch() {
        val res = LocalMusicResolver.resolve("Galactic Submarine", library)
        assertTrue(res is MusicResolution.NoMatch)
    }
}
