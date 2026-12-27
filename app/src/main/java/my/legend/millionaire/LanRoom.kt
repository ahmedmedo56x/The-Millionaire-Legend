package my.legend.millionaire

/**
 * Pure, thread-safe room state for the LAN tournament.
 *
 * Deliberately free of Android dependencies so the join/leave/capacity rules
 * can be unit-tested on the JVM. All socket and NSD work lives in
 * [LanServer]/[LanClient]; this class is the single source of truth for the
 * player list that the host UI renders.
 */
data class LanPlayer(
    val id: String,
    val name: String,
    val joinedAt: Long
)

sealed class LanJoinResult {
    data class Accepted(val player: LanPlayer, val players: List<LanPlayer>) : LanJoinResult()
    data class Rejected(val reason: String) : LanJoinResult()
}

class LanRoom(
    val code: String,
    private val capacity: Int = MAX_PLAYERS
) {
    companion object {
        const val MAX_PLAYERS = 4
        const val MAX_NAME_LENGTH = 24
        const val MAX_ID_LENGTH = 64
        private val CODE_PATTERN = Regex("^[0-9]{6}$")

        fun isValidCode(code: String?): Boolean =
            code != null && CODE_PATTERN.matches(code.trim())

        /**
         * Formats a number as the six-character ASCII room code. The value is
         * kept as a String so leading zeros (for example 004821) survive.
         */
        fun formatCode(value: Int): String {
            val normalized = ((value % 1_000_000) + 1_000_000) % 1_000_000
            return normalized.toString().padStart(6, '0')
        }

        /** Trims, collapses whitespace, strips control chars and caps length. */
        fun sanitizeName(raw: String?): String {
            if (raw == null) return ""
            return raw
                .replace(Regex("[\\s\\u0000-\\u001F\\u007F]+"), " ")
                .trim()
                .take(MAX_NAME_LENGTH)
                .trim()
        }
    }

    private val players = LinkedHashMap<String, LanPlayer>()
    private var closed = false

    @Synchronized
    fun join(id: String?, name: String?): LanJoinResult {
        if (closed) return LanJoinResult.Rejected("room_closed")
        val cleanId = id?.trim().orEmpty()
        if (cleanId.isEmpty() || cleanId.length > MAX_ID_LENGTH) {
            return LanJoinResult.Rejected("invalid_player")
        }
        val cleanName = sanitizeName(name)
        if (cleanName.isEmpty()) return LanJoinResult.Rejected("invalid_name")
        if (players.containsKey(cleanId)) return LanJoinResult.Rejected("duplicate_player")
        if (players.values.any { it.name.equals(cleanName, ignoreCase = true) }) {
            return LanJoinResult.Rejected("duplicate_name")
        }
        if (players.size >= capacity) return LanJoinResult.Rejected("room_full")
        val player = LanPlayer(cleanId, cleanName, System.currentTimeMillis())
        players[cleanId] = player
        return LanJoinResult.Accepted(player, players.values.toList())
    }

    @Synchronized
    fun leave(id: String?): Boolean = players.remove(id) != null

    @Synchronized
    fun snapshot(): List<LanPlayer> = players.values.toList()

    @Synchronized
    fun count(): Int = players.size

    @Synchronized
    fun capacity(): Int = capacity

    @Synchronized
    fun isClosed(): Boolean = closed

    @Synchronized
    fun close(): List<LanPlayer> {
        closed = true
        val snapshot = players.values.toList()
        players.clear()
        return snapshot
    }
}
