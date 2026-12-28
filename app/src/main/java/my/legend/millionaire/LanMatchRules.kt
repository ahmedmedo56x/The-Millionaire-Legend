package my.legend.millionaire

/**
 * Pure competition rules shared by the LAN host UI and the JVM tests.
 *
 * The host remains authoritative at runtime; this object only defines the
 * deterministic rules so modes, targets, team points and winners cannot drift
 * between the UI, documentation and tests.
 */
enum class LanMode(val wire: String) {
    DUEL("duel"),
    TRIPLE("triple"),
    TEAM("team"),
    FFA4("ffa4");

    val isTeam: Boolean
        get() = this == TEAM
}

data class LanRoundScore(
    val playerPoints: Map<String, Int> = emptyMap(),
    val teamPoints: Map<Int, Int> = emptyMap()
)

object LanMatchRules {
    const val MAX_PLAYERS = LanRoom.MAX_PLAYERS
    const val TEAM_TARGET = 40
    const val INDIVIDUAL_TARGET = 25

    /** Automatic mode for 2/3 players. Four players require a host choice. */
    fun modeFor(playerCount: Int, chosen: LanMode? = null): LanMode? = when (playerCount) {
        2 -> LanMode.DUEL
        3 -> LanMode.TRIPLE
        4 -> if (chosen == LanMode.TEAM || chosen == LanMode.FFA4) chosen else null
        else -> null
    }

    fun targetFor(mode: LanMode): Int = if (mode.isTeam) TEAM_TARGET else INDIVIDUAL_TARGET

    /** 2vs2: both correct 2, exactly one correct 1, none 0. */
    fun teamPointsFor(correctAnswers: Int): Int = when {
        correctAnswers >= 2 -> 2
        correctAnswers == 1 -> 1
        else -> 0
    }

    /** Singles: one point for a correct answer, zero otherwise. */
    fun individualPointsFor(correct: Boolean): Int = if (correct) 1 else 0

    /**
     * Per-question answer indexes that were already scored. Two submitted
     * answers for the same player and question must only count once.
     */
    fun answerKey(playerId: String, questionIndex: Int): String = "$playerId:$questionIndex"

    /** True when [mapped] already contains this player's answer for [questionIndex]. */
    fun isDuplicate(mapped: Map<String, Int>, playerId: String, questionIndex: Int): Boolean =
        mapped.containsKey(answerKey(playerId, questionIndex))

    /**
     * Records one answer once per player and question. Returns the new map
     * size, or 0 when the answer was a duplicate (already recorded).
     */
    fun recordAnswer(mapped: MutableMap<String, Int>, playerId: String, questionIndex: Int, choice: Int): Int {
        val key = answerKey(playerId, questionIndex)
        if (mapped.containsKey(key)) return 0
        mapped[key] = choice
        return mapped.size
    }

    /**
     * Team pairing for 2vs2: both teammates must have answered the same question
     * index. Returns the points to add, or null when the pair is not complete
     * yet (the question has not been scored for this team index).
     */
    fun teamPairPoints(
        mapped: Map<String, Int>,
        team: List<String>,
        questionIndex: Int,
        correct: Int,
        alreadyScored: Boolean,
    ): Int? {
        if (alreadyScored) return null
        if (team.size != 2) return null
        val first = mapped[answerKey(team[0], questionIndex)] ?: return null
        val second = mapped[answerKey(team[1], questionIndex)] ?: return null
        val correctCount = (if (first == correct) 1 else 0) + (if (second == correct) 1 else 0)
        return teamPointsFor(correctCount)
    }

    /** Returns every competitor that reached the target (normally one). */
    fun winnersAtTarget(scores: Map<String, Int>, target: Int): List<String> =
        scores.filterValues { it >= target }.keys.sorted()

    /** Highest score(s); a tie returns more than one key. */
    fun highestScores(scores: Map<String, Int>): List<String> {
        if (scores.isEmpty()) return emptyList()
        val best = scores.values.maxOrNull() ?: 0
        return scores.filterValues { it == best }.keys.sorted()
    }

    fun hasReachedTarget(scores: Map<String, Int>, target: Int): Boolean =
        scores.values.any { it >= target }
}
