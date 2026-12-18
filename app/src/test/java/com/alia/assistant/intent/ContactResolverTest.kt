package com.alia.assistant.intent

import com.alia.assistant.voice.ContactAlias
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ContactResolverTest {

    private val sampleContacts = listOf(
        ContactIdentity("1", "Mom", listOf(PhoneEntry("+256772418902", "Mobile"))),
        ContactIdentity("2", "Joseph Kizza", listOf(PhoneEntry("+256701222333", "Mobile"), PhoneEntry("+256782444555", "Work"))),
        ContactIdentity("3", "Joseph Mukasa", listOf(PhoneEntry("+256752666777", "Mobile"))),
        ContactIdentity("4", "Christopher Wasswa", listOf(PhoneEntry("+256774888999", "Mobile"))),
        ContactIdentity("5", "Sarah Namukasa", listOf(PhoneEntry("+256704119384", "Mobile")))
    )

    @Test
    fun exactSingleNumberMatchAutoDials() {
        val res = ContactResolver.resolve("Mom", sampleContacts)
        assertTrue(res is ContactResolution.DirectDial)
        val dial = res as ContactResolution.DirectDial
        assertEquals("Mom", dial.contact.displayName)
    }

    @Test
    fun ambiguousSharedFirstNameTriggersClarificationInsteadOfBlindDial() {
        val res = ContactResolver.resolve("Joseph", sampleContacts)
        assertTrue(res is ContactResolution.NeedsClarification)
        val clar = res as ContactResolution.NeedsClarification
        assertEquals(2, clar.candidates.size)
    }

    @Test
    fun multiNumberContactRequestsNumberChoice() {
        val res = ContactResolver.resolve("Joseph Kizza", sampleContacts)
        assertTrue(res is ContactResolution.NeedsClarification)
        val clar = res as ContactResolution.NeedsClarification
        assertEquals("Joseph Kizza", clar.numberChoicesForSingleContact?.displayName)
    }

    @Test
    fun phoneticAndMisspellingMatchesSarahAndJosephMukasa() {
        val resSara = ContactResolver.resolve("Sara", sampleContacts)
        assertTrue(resSara is ContactResolution.DirectDial || resSara is ContactResolution.NeedsClarification)
        val top = ContactResolver.scoreAndRankCandidates("Josef Mukasa", sampleContacts).first()
        assertEquals("Joseph Mukasa", top.contact.displayName)
    }

    @Test
    fun savedAliasMapsChrisToChristopher() {
        val aliases = listOf(ContactAlias("Chris", "Christopher"))
        val res = ContactResolver.resolve("Chris", sampleContacts, aliases)
        assertTrue(res is ContactResolution.DirectDial)
        val dial = res as ContactResolution.DirectDial
        assertEquals("Christopher Wasswa", dial.contact.displayName)
    }
}
