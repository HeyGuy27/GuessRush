import { getGameState, setGameState } from './state.js';
import { MODES, PERSONAL_BEST_MODE_IDS, MODE_IDS, DIFFICULTY_IDS } from './config.js';
import {
    createDefaultStats, createDefaultEasterEggs, getFavoriteMode,
    getBestScoresByMode, normalizeDailyStats
} from './logic.js';

export { createDefaultStats, getFavoriteMode, getBestScoresByMode };

/**
 * The single stats-reset used everywhere in the logic layer (#85):
 * fresh default stats + easter-egg tracking, favorite cleared.
 * UI reset handlers should call this instead of rebuilding stats.
 */
export function resetStats() {
    setGameState(state => ({
        ...state,
        stats: createDefaultStats(),
        easterEggs: createDefaultEasterEggs()
    }));
    return getGameState().stats;
}

function baseStats() {
    return { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalWinTime: 0, totalAttempts: 0, totalScore: 0 };
}

/** Merge saved stats over defaults so new modes/fields always exist
 *  and legacy 'bot'/'practice' personal-best cards drop out (#20/#21). */
export function normalizeStats(saved = {}) {
    const defaults = createDefaultStats();
    const stats = { ...defaults, ...(saved || {}) };
    stats.bestByMode = { ...defaults.bestByMode, ...(saved?.bestByMode || {}) };
    stats.personalBests = Object.fromEntries(PERSONAL_BEST_MODE_IDS.map(mode => [
        mode, { ...defaults.personalBests[mode], ...(saved?.personalBests?.[mode] || {}) }
    ]));
    stats.advancedStats = Object.fromEntries(MODE_IDS.map(mode => [
        mode, Object.fromEntries(DIFFICULTY_IDS.map(diff => [
            diff, { ...baseStats(), ...(saved?.advancedStats?.[mode]?.[diff] || {}) }
        ]))
    ]));
    stats.dailyStats = normalizeDailyStats(saved?.dailyStats);
    stats.streak = { ...defaults.streak, ...(saved?.streak || {}) };
    stats.ranking = { ...defaults.ranking, ...(saved?.ranking || {}) };
    stats.modesWon = { ...(saved?.modesWon || {}) };
    stats.modesPlayed = { ...(saved?.modesPlayed || {}) };
    stats.favoriteMode = getFavoriteMode(stats)?.mode || null;
    return stats;
}

/**
 * Update personal bests for a mode (#20/#22). Practice and the legacy
 * 'bot' alias never get a card. Time is clamped to >=1s so a
 * first-guess win never records a 0s best. `scoreOnly` (e.g. a lost
 * Streak run) updates best score without touching time/efficiency.
 */
export function updatePersonalBests(mode, score, time, efficiency, { scoreOnly = false } = {}) {
    if (!PERSONAL_BEST_MODE_IDS.includes(mode)) return;
    setGameState(state => {
        const personalBests = normalizeStats(state.stats).personalBests;
        const current = personalBests[mode];
        const next = { ...current };
        if (current.bestScore === Infinity || current.bestScore == null || score > current.bestScore) {
            next.bestScore = score;
        }
        if (!scoreOnly) {
            const t = Math.max(1, time || 1);
            if (current.bestTime === Infinity || current.bestTime == null ||
                current.bestTime === 0 || t < current.bestTime) {
                next.bestTime = t;
            }
            if (!current.bestEfficiency || efficiency > current.bestEfficiency) {
                next.bestEfficiency = efficiency;
            }
        }
        return { ...state, stats: { ...state.stats,
            personalBests: { ...personalBests, [mode]: next } } };
    });
}

/**
 * Per-mode/per-difficulty stats (#17/#19/#24). totalWinTime only
 * accumulates wins, so Average Time is wins-only.
 */
export function updateAdvancedStats(mode, difficulty, won, time, attempts, score) {
    if (!MODE_IDS.includes(mode)) return;
    const diff = DIFFICULTY_IDS.includes(difficulty) ? difficulty : 'easy';
    setGameState(state => {
        const advancedStats = normalizeStats(state.stats).advancedStats;
        const current = advancedStats[mode][diff];
        const next = {
            gamesPlayed: current.gamesPlayed + 1,
            gamesWon: current.gamesWon + (won ? 1 : 0),
            totalTime: current.totalTime + (time || 0),
            totalWinTime: (current.totalWinTime || 0) + (won ? Math.max(1, time || 1) : 0),
            totalAttempts: current.totalAttempts + (attempts || 0),
            totalScore: current.totalScore + (score || 0)
        };
        return { ...state, stats: { ...state.stats, advancedStats: {
            ...advancedStats, [mode]: { ...advancedStats[mode], [diff]: next } } } };
    });
}

/** Count a completed game toward modesPlayed + favorite (#23). */
export function recordModePlayed(mode) {
    if (!MODE_IDS.includes(mode)) return;
    setGameState(state => {
        const modesPlayed = { ...(state.stats.modesPlayed || {}),
            [mode]: ((state.stats.modesPlayed || {})[mode] || 0) + 1 };
        const stats = { ...state.stats, modesPlayed };
        stats.favoriteMode = getFavoriteMode(stats)?.mode || null;
        return { ...state, stats };
    });
}

export function calculateExperience(won, score, difficulty, attempts, time) {
    let exp = 10; // base experience for playing
    if (won) {
        exp += 50;
        if (score > 1000) exp += 25;
        if (score > 2000) exp += 50;
        if (score > 3000) exp += 100;
        if (attempts <= 3) exp += 30;
        if (attempts <= 5) exp += 20;
        if (attempts <= 7) exp += 10;
        if (time < 30) exp += 20;
        if (time < 60) exp += 10;
    }
    const difficultyMultipliers = { easy: 1, medium: 1.5, hard: 2, chaos: 3 };
    exp *= difficultyMultipliers[difficulty] || 1;
    return Math.round(exp);
}

export function updateRanking(experienceEarned) {
    setGameState(state => {
        const ranking = { ...createDefaultStats().ranking, ...(state.stats.ranking || {}) };
        const newTotalExp = ranking.totalExperience + experienceEarned;
        let newLevel = ranking.currentLevel;
        for (let i = ranking.levelThresholds.length - 1; i >= 0; i--) {
            if (newTotalExp >= ranking.levelThresholds[i]) { newLevel = i + 1; break; }
        }
        return { ...state, stats: { ...state.stats, ranking: {
            ...ranking,
            currentLevel: newLevel,
            currentTitle: ranking.titles[Math.min(newLevel - 1, ranking.titles.length - 1)],
            totalExperience: newTotalExp
        } } };
    });
}

/** Calculated stats; averageTime is wins-only (#24). */
export function getCalculatedStats(mode, difficulty) {
    const state = getGameState();
    const stats = normalizeStats(state.stats).advancedStats[mode]?.[difficulty];
    if (!stats || stats.gamesPlayed === 0) {
        return { averageTime: 0, averageAttempts: 0, successRate: 0, averageScore: 0 };
    }
    return {
        averageTime: stats.gamesWon > 0
            ? Math.round((stats.totalWinTime || 0) / stats.gamesWon) : 0,
        averageAttempts: Math.round((stats.totalAttempts / stats.gamesPlayed) * 10) / 10,
        successRate: Math.round((stats.gamesWon / stats.gamesPlayed) * 100),
        averageScore: Math.round(stats.totalScore / stats.gamesPlayed)
    };
}

/**
 * Personal Bests cards (#20/#22): every scored mode (10), never bot
 * or practice, each exposing best score, best time and efficiency.
 */
export function getFormattedPersonalBests() {
    const state = getGameState();
    const bests = normalizeStats(state.stats).personalBests;
    const formatted = {};
    for (const mode of PERSONAL_BEST_MODE_IDS) {
        const b = bests[mode];
        formatted[mode] = {
            mode, label: MODES[mode].label, icon: MODES[mode].icon,
            bestScore: (b.bestScore === Infinity || b.bestScore == null) ? 'N/A' : b.bestScore,
            bestTime: (b.bestTime === Infinity || b.bestTime == null || b.bestTime === 0)
                ? '—' : `${b.bestTime}s`,
            bestTimeSeconds: (b.bestTime === Infinity || b.bestTime == null || b.bestTime === 0)
                ? null : b.bestTime,
            bestEfficiency: !b.bestEfficiency ? 'N/A' : `${b.bestEfficiency}%`,
            bestEfficiencyValue: b.bestEfficiency || 0
        };
    }
    return formatted;
}
export function getPersonalBestCards() {
    return Object.values(getFormattedPersonalBests());
}

export function getRankingProgress() {
    const state = getGameState();
    const ranking = { ...createDefaultStats().ranking, ...(state.stats.ranking || {}) };
    const currentLevel = ranking.currentLevel;
    const currentThreshold = ranking.levelThresholds[currentLevel - 1] || 0;
    const nextThreshold = ranking.levelThresholds[currentLevel] || currentThreshold;
    const expInCurrentLevel = ranking.totalExperience - currentThreshold;
    const expNeededForNextLevel = nextThreshold - currentThreshold;
    return {
        currentLevel,
        currentTitle: ranking.currentTitle,
        totalExperience: ranking.totalExperience,
        expInCurrentLevel,
        expNeededForNextLevel,
        progressPercentage: expNeededForNextLevel > 0
            ? Math.round((expInCurrentLevel / expNeededForNextLevel) * 100) : 100,
        nextLevel: currentLevel + 1,
        nextTitle: ranking.titles[currentLevel] || ranking.currentTitle
    };
}

export function calculateEfficiency(attempts, maxAttempts, time, difficulty) {
    const attemptEfficiency = Number.isFinite(maxAttempts) && maxAttempts > 0
        ? Math.max(0, 100 - ((attempts / maxAttempts) * 100)) : 50;
    const timeEfficiency = Math.max(0, 100 - (time / 60) * 20);
    const difficultyBonus = { easy: 0, medium: 5, hard: 10, chaos: 15 }[difficulty] || 0;
    const efficiency = (attemptEfficiency * 0.7) + (timeEfficiency * 0.3) + difficultyBonus;
    return Math.min(100, Math.max(0, Math.round(efficiency)));
}
