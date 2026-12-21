package com.alia.assistant.intent

import com.alia.assistant.voice.AppAlias
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class InstalledAppResolverTest {

    private val sampleApps = listOf(
        InstalledAppEntry("com.whatsapp", "WhatsApp"),
        InstalledAppEntry("com.whatsapp.w4b", "WhatsApp Business"),
        InstalledAppEntry("com.google.android.youtube", "YouTube"),
        InstalledAppEntry("org.telegram.messenger", "Telegram"),
        InstalledAppEntry("com.zhiliaoapp.musically", "TikTok"),
        InstalledAppEntry("com.mtn.momo", "MTN MoMo"),
        InstalledAppEntry("com.mtn.uganda", "MTN Uganda")
    )

    @Test
    fun misheardWhatsAppPhrasesResolveDirectlyToWhatsApp() {
        listOf("what's up", "what app", "whats app", "what stop", "watts app").forEach { spoken ->
            val res = InstalledAppResolver.resolve(spoken, sampleApps)
            assertTrue("Expected DirectOpen for '$spoken' but got $res", res is AppResolution.DirectOpen)
            assertEquals("com.whatsapp", (res as AppResolution.DirectOpen).app.packageName)
        }
    }

    @Test
    fun whatsAppBusinessOpensBusinessApp() {
        val res = InstalledAppResolver.resolve("whatsapp business", sampleApps)
        assertTrue(res is AppResolution.DirectOpen)
        assertEquals("com.whatsapp.w4b", (res as AppResolution.DirectOpen).app.packageName)
    }

    @Test
    fun customAppAliasOverridesAndResolvesDirectly() {
        val aliases = listOf(AppAlias("chats", "WhatsApp", "com.whatsapp"))
        val res = InstalledAppResolver.resolve("chats", sampleApps, aliases)
        assertTrue(res is AppResolution.DirectOpen)
        assertEquals("WhatsApp", (res as AppResolution.DirectOpen).app.displayName)
    }

    @Test
    fun ambiguousPrefixTriggersClarificationInsteadOfGuessing() {
        val res = InstalledAppResolver.resolve("mtn", sampleApps)
        assertTrue(res is AppResolution.NeedsClarification)
        val clar = res as AppResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun unknownAppReturnsNoMatch() {
        val res = InstalledAppResolver.resolve("banana spacecraft", sampleApps)
        assertTrue(res is AppResolution.NoMatch)
    }
}
