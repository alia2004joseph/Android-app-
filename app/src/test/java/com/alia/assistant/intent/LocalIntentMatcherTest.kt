package com.alia.assistant.intent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalIntentMatcherTest {

    @Test
    fun naturalFlashlightVariationsWork() {
        val i1 = LocalIntentMatcher.parseIntent("Alia, could you switch on my flashlight?")
        assertEquals(ParsedIntent.Flashlight(true), i1)

        val i2 = LocalIntentMatcher.parseIntent("I need some light")
        assertEquals(ParsedIntent.Flashlight(true), i2)

        val i3 = LocalIntentMatcher.parseIntent("Hey Alia turn off the torch")
        assertEquals(ParsedIntent.Flashlight(false), i3)

        val i4 = LocalIntentMatcher.parseIntent("close the light")
        assertEquals(ParsedIntent.Flashlight(false), i4)
    }

    @Test
    fun closeAppAndGoHomeDoNotCollideWithFlashlight() {
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("close app"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("close this app"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("close WhatsApp"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("go home"))
        assertEquals(ParsedIntent.CloseApp, LocalIntentMatcher.parseIntent("minimize"))
    }

    @Test
    fun mobileDataAndControlPanelOpenInternetPanel() {
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("turn on mobile data"))
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("turn off data connection"))
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("close data"))
        assertEquals(ParsedIntent.OpenApp(AppTarget.MOBILE_DATA), LocalIntentMatcher.parseIntent("open control panel"))
        assertEquals(ParsedIntent.DateQuery, LocalIntentMatcher.parseIntent("what is the date"))
    }

    @Test
    fun naturalBatteryAndAppVariationsWork() {
        assertTrue(LocalIntentMatcher.parseIntent("How much battery do I have left?") is ParsedIntent.Battery)
        val app = LocalIntentMatcher.parseIntent("Can you open WhatsApp for me?")
        assertTrue(app is ParsedIntent.OpenAppQuery && app.query.equals("WhatsApp", ignoreCase = true))
        val misheard = LocalIntentMatcher.parseIntent("open what's up")
        assertTrue(misheard is ParsedIntent.OpenAppQuery && misheard.query.equals("what's up", ignoreCase = true))
        val bare = LocalIntentMatcher.parseIntent("what's up")
        assertTrue(bare is ParsedIntent.OpenAppQuery)
        val tg = LocalIntentMatcher.parseIntent("Please open Telegram")
        assertTrue(tg is ParsedIntent.OpenAppQuery && tg.query.equals("Telegram", ignoreCase = true))
    }

    @Test
    fun aliasTeachingExtractsContactAndAppAliases() {
        val res = LocalIntentMatcher.parseIntent("When I say Chris, I mean Christopher")
        assertTrue(res is ParsedIntent.TeachAlias)
        val alias = res as ParsedIntent.TeachAlias
        assertEquals("Chris", alias.spokenAlias)
        assertEquals("Christopher", alias.targetName)

        val appRes = LocalIntentMatcher.parseIntent("When I say chats, open WhatsApp")
        assertTrue(appRes is ParsedIntent.TeachAppAlias)
        val appAlias = appRes as ParsedIntent.TeachAppAlias
        assertEquals("chats", appAlias.spokenAlias)
        assertEquals("WhatsApp", appAlias.targetAppName)
    }

    @Test
    fun offlineMathAndTimerWork() {
        val math = LocalIntentMatcher.parseIntent("What is twenty five plus seventeen")
        assertTrue(math is ParsedIntent.MathQuery)
        assertEquals("42", (math as ParsedIntent.MathQuery).formattedAnswer)

        val timer = LocalIntentMatcher.parseIntent("Set timer for five minutes")
        assertTrue(timer is ParsedIntent.Timer)
        assertEquals(300, (timer as ParsedIntent.Timer).seconds)
    }

    @Test
    fun clarificationReplyMatchesNumberAndLabel() {
        val options = listOf(
            LocalIntentMatcher.ClarificationOption("1", "Joseph Kizza", "Mobile", "+256 ••• 333", "+256701222333"),
            LocalIntentMatcher.ClarificationOption("2", "Joseph Mukasa", "Work", "+256 ••• 777", "+256752666777")
        )
        val s1 = LocalIntentMatcher.resolveClarificationReply("the second one", options)
        assertTrue(s1 is LocalIntentMatcher.ClarificationSelection.Selected)
        assertEquals("Joseph Mukasa", (s1 as LocalIntentMatcher.ClarificationSelection.Selected).option.displayName)

        val s2 = LocalIntentMatcher.resolveClarificationReply("cancel please", options)
        assertTrue(s2 is LocalIntentMatcher.ClarificationSelection.Cancelled)
    }

    @Test
    fun playMusicAndControlsWork() {
        val song = LocalIntentMatcher.parseIntent("play Kampala")
        assertTrue(song is ParsedIntent.PlayMusic)
        assertEquals("Kampala", (song as ParsedIntent.PlayMusic).query)
        assertEquals(null, song.appHint)

        val appSong = LocalIntentMatcher.parseIntent("play Eddy Kenzo on Spotify")
        assertTrue(appSong is ParsedIntent.PlayMusic)
        assertEquals("Eddy Kenzo", (appSong as ParsedIntent.PlayMusic).query)
        assertEquals("Spotify", appSong.appHint)

        assertEquals(ParsedIntent.MusicControl(MusicControlAction.PAUSE), LocalIntentMatcher.parseIntent("pause music"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.RESUME), LocalIntentMatcher.parseIntent("resume"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.NEXT), LocalIntentMatcher.parseIntent("next song"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.PREVIOUS), LocalIntentMatcher.parseIntent("previous song"))
        assertEquals(ParsedIntent.MusicControl(MusicControlAction.STOP), LocalIntentMatcher.parseIntent("stop music"))
    }

    @Test
    fun brightnessCommandsDoNotCollideWithLightsOrVolume() {
        assertEquals(ParsedIntent.Brightness(BrightnessMode.UP), LocalIntentMatcher.parseIntent("brightness up"))
        assertEquals(ParsedIntent.Brightness(BrightnessMode.DOWN), LocalIntentMatcher.parseIntent("dim screen"))
        assertEquals(ParsedIntent.Brightness(BrightnessMode.MAX, 100), LocalIntentMatcher.parseIntent("max brightness"))
        assertEquals(ParsedIntent.Brightness(BrightnessMode.SET_PERCENT, 50), LocalIntentMatcher.parseIntent("set brightness to 50 percent"))
    }
}
