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
    }

    @Test
    fun naturalBatteryAndAppVariationsWork() {
        assertTrue(LocalIntentMatcher.parseIntent("How much battery do I have left?") is ParsedIntent.Battery)
        val app = LocalIntentMatcher.parseIntent("Can you open WhatsApp for me?")
        assertTrue(app is ParsedIntent.OpenApp && app.target == AppTarget.WHATSAPP)
        val tg = LocalIntentMatcher.parseIntent("Please open Telegram")
        assertTrue(tg is ParsedIntent.OpenApp && tg.target == AppTarget.TELEGRAM)
    }

    @Test
    fun aliasTeachingExtractsSpokenAndTargetNames() {
        val res = LocalIntentMatcher.parseIntent("When I say Chris, I mean Christopher")
        assertTrue(res is ParsedIntent.TeachAlias)
        val alias = res as ParsedIntent.TeachAlias
        assertEquals("Chris", alias.spokenAlias)
        assertEquals("Christopher", alias.targetName)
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
}
