package my.legend.millionaire

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LanRoomTest {

    @Test
    fun codeFormatIsValidated() {
        assertTrue(LanRoom.isValidCode("482915"))
        assertTrue(LanRoom.isValidCode("004821"))
        assertTrue(LanRoom.isValidCode("000000"))
        assertFalse(LanRoom.isValidCode("12345"))
        assertFalse(LanRoom.isValidCode("1234567"))
        assertFalse(LanRoom.isValidCode("12a456"))
        assertFalse(LanRoom.isValidCode("١٢٣٤٥٦"))
        assertFalse(LanRoom.isValidCode(null))
    }

    @Test
    fun codeGeneratorKeepsLeadingZeroes() {
        assertEquals("004821", LanRoom.formatCode(4821))
        assertEquals("000000", LanRoom.formatCode(0))
        assertEquals("999999", LanRoom.formatCode(999999))
    }

    @Test
    fun defaultCapacityIsFourIncludingTheHost() {
        val room = LanRoom("004821")
        assertEquals(4, room.capacity())
        assertTrue(room.join("host-1", "المضيف") is LanJoinResult.Accepted)
        assertTrue(room.join("guest-1", "سارة") is LanJoinResult.Accepted)
        assertTrue(room.join("guest-2", "يوسف") is LanJoinResult.Accepted)
        assertTrue(room.join("guest-3", "ليلى") is LanJoinResult.Accepted)
        assertEquals(LanJoinResult.Rejected("room_full"), room.join("guest-4", "خالد"))
        assertEquals(4, room.count())
    }

    @Test
    fun hostAndGuestAreBothRegistered() {
        val room = LanRoom("482915")
        val host = room.join("host-1", "المضيف")
        assertTrue(host is LanJoinResult.Accepted)
        val guest = room.join("guest-1", "سارة")
        assertTrue(guest is LanJoinResult.Accepted)
        assertEquals(2, room.count())
        assertEquals(listOf("المضيف", "سارة"), room.snapshot().map { it.name })
    }

    @Test
    fun wrongCodeIsRejectedBeforeRegistration() {
        // The room itself never sees a wrong code: LanServer validates it first.
        // This test documents the validation contract used by the server.
        assertFalse(LanRoom.isValidCode("000000x"))
        val room = LanRoom("482915")
        assertTrue(room.join("host-1", "المضيف") is LanJoinResult.Accepted)
        assertEquals(1, room.count())
    }

    @Test
    fun duplicatePlayerIdIsRejected() {
        val room = LanRoom("482915")
        room.join("host-1", "المضيف")
        val duplicate = room.join("host-1", "لاعب آخر")
        assertEquals(LanJoinResult.Rejected("duplicate_player"), duplicate)
        assertEquals(1, room.count())
    }

    @Test
    fun duplicateNameIsRejectedCaseInsensitively() {
        val room = LanRoom("482915")
        room.join("host-1", "المضيف")
        room.join("guest-1", "Sara")
        val duplicate = room.join("guest-2", "sara")
        assertEquals(LanJoinResult.Rejected("duplicate_name"), duplicate)
        assertEquals(2, room.count())
    }

    @Test
    fun fullRoomRejectsTheNextPlayer() {
        val room = LanRoom("482915", capacity = 2)
        assertTrue(room.join("host-1", "المضيف") is LanJoinResult.Accepted)
        assertTrue(room.join("guest-1", "سارة") is LanJoinResult.Accepted)
        assertEquals(LanJoinResult.Rejected("room_full"), room.join("guest-2", "يوسف"))
        assertEquals(2, room.count())
    }

    @Test
    fun closedRoomRejectsPlayers() {
        val room = LanRoom("482915")
        room.join("host-1", "المضيف")
        room.close()
        assertEquals(LanJoinResult.Rejected("room_closed"), room.join("guest-1", "سارة"))
        assertTrue(room.isClosed())
        assertEquals(0, room.count())
    }

    @Test
    fun leavingRemovesThePlayerAndFreesTheSlot() {
        val room = LanRoom("482915", capacity = 2)
        room.join("host-1", "المضيف")
        room.join("guest-1", "سارة")
        assertTrue(room.leave("guest-1"))
        assertEquals(1, room.count())
        assertTrue(room.join("guest-2", "سارة") is LanJoinResult.Accepted)
    }

    @Test
    fun invalidNamesAreRejected() {
        val room = LanRoom("482915")
        assertEquals(LanJoinResult.Rejected("invalid_name"), room.join("host-1", "   "))
        assertEquals(LanJoinResult.Rejected("invalid_name"), room.join("host-1", null))
        val accepted = room.join("host-2", "  أسطورة   المليون  ")
        assertTrue(accepted is LanJoinResult.Accepted)
        assertEquals("أسطورة المليون", (accepted as LanJoinResult.Accepted).player.name)
    }

    @Test
    fun nameIsSanitizedAndCapped() {
        val longName = "ا".repeat(40)
        assertEquals(24, LanRoom.sanitizeName(longName).length)
        assertEquals("سارة مريم", LanRoom.sanitizeName("  سارة\n\tمريم  "))
        assertEquals("", LanRoom.sanitizeName("\u0000\u0007"))
    }
}
