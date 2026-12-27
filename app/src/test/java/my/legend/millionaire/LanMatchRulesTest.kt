package my.legend.millionaire

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LanMatchRulesTest {

    @Test
    fun modeIsAutomaticForTwoAndThreePlayers() {
        assertEquals(LanMode.DUEL, LanMatchRules.modeFor(2))
        assertEquals(LanMode.TRIPLE, LanMatchRules.modeFor(3))
        assertNull(LanMatchRules.modeFor(1))
        assertNull(LanMatchRules.modeFor(5))
    }

    @Test
    fun fourPlayersMustChooseOneOfTheTwoModes() {
        assertNull(LanMatchRules.modeFor(4))
        assertNull(LanMatchRules.modeFor(4, LanMode.DUEL))
        assertEquals(LanMode.TEAM, LanMatchRules.modeFor(4, LanMode.TEAM))
        assertEquals(LanMode.FFA4, LanMatchRules.modeFor(4, LanMode.FFA4))
    }

    @Test
    fun targetsAreFortyForTeamsAndTwentyFiveForSingles() {
        assertEquals(40, LanMatchRules.targetFor(LanMode.TEAM))
        assertEquals(25, LanMatchRules.targetFor(LanMode.DUEL))
        assertEquals(25, LanMatchRules.targetFor(LanMode.TRIPLE))
        assertEquals(25, LanMatchRules.targetFor(LanMode.FFA4))
    }

    @Test
    fun teamPointsCoverAllFourAnswerCombinations() {
        assertEquals(2, LanMatchRules.teamPointsFor(2))
        assertEquals(1, LanMatchRules.teamPointsFor(1))
        assertEquals(0, LanMatchRules.teamPointsFor(0))
    }

    @Test
    fun individualPointsAreOneOrZero() {
        assertEquals(1, LanMatchRules.individualPointsFor(true))
        assertEquals(0, LanMatchRules.individualPointsFor(false))
    }

    @Test
    fun targetAndHighestScoreHelpersDoNotDoubleCount() {
        val scores = mapOf("a" to 24, "b" to 25, "c" to 25)
        val winners = LanMatchRules.winnersAtTarget(scores, 25)
        assertEquals(listOf("b", "c"), winners)
        assertTrue(LanMatchRules.hasReachedTarget(scores, 25))
        assertFalse(LanMatchRules.hasReachedTarget(scores, 26))
        assertEquals(listOf("b", "c"), LanMatchRules.highestScores(scores))
    }
}
