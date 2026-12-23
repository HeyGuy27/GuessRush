import { getGameState, setGameState, _internalGameState, getCurrentNumber } from './state.js';
import { unlockAchievement } from './achievements.js';
import { getItem, setItem, saveDailyProgress, getDailyProgress, clearDailyProgress,
    dailyResultKey } from './storage.js';
import { CHAOS_INTERVAL_MS, BLITZ_TIME_SEC, getModeSettings,
    MAX_HINTS, HINT_FREE_COUNT, HINT_ATTEMPT_COST } from './config.js';
import {
    parseGuessInput, isGameOver, calculateScore as calculateScorePure,
    isPerfectGame as isPerfectGamePure, dailyDateString, dailyNumberForDate,
    evaluateAchievementTier, DAILY_ATTEMPTS,
    getGuessFeedback, streakRoundSettings, comparePersonalBest,
    elapsedSeconds, hintRangeFor, markGuessesStale, getNextMathHint,
    getMathHintsInfo, isPrimeNumber, chooseBotGuess, updateBotBounds,
    getVictoryFeedback, findNextAchievement, getNearAchievementTracker,
    dailyStreakDisplay, normalizeDailyStats
, seededNumber } from './logic.js';
import {
    updatePersonalBests,
    updateAdvancedStats,
    updateRanking,
    calculateExperience,
    calculateEfficiency,
    recordModePlayed
} from './statsManager.js';
import { evaluateEasterEggs, resetEasterEggTracking } from './easterEggs.js';

export const calculateScore = calculateScorePure;
export const isPerfectGame = isPerfectGamePure;

const TIMER_FIELDS = [
    'chaosCountdownInterval', 'chaosTimeout',
    'blitzInterval', 'blitzTimeout', 'botInterval', 'botTimeout'
];

// DOM access is funnelled through these two guards (#90) so the logic
// layer runs (and is testable) without a document/window.
function notifyUI() {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('guessrush:update-ui'));
}
function setFeedback(text, className) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('feedbackMessage');
    if (el) { el.textContent = text; el.className = className; }
}
function disablePlayControls() {
    if (typeof document === 'undefined') return;
    for (const id of ['guessInput', 'submitGuess', 'helpButton']) {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
    }
}

/** Persist in-progress Daily guesses/attempts/hints (#5), keyed by the
 *  UTC day the game started (#12). */
export function persistDailyProgress() {
    const state = _internalGameState();
    if (state.gameMode !== 'daily' || state.gameOver || !state.dailyDate) return;
    const progress = {
        date: state.dailyDate,
        guessHistory: state.guessHistory || [],
        attemptsLeft: state.attemptsLeft,
        maxAttempts: state.maxAttempts,
        hintsUsed: state.hintsUsed || 0,
        usedHelp: Boolean(state.usedHelp),
        elapsedMs: state.startTime ? Date.now() - state.startTime : 0
    };
    saveDailyProgress(state.dailyDate, progress);
    setGameState(s => ({ ...s, dailyProgress: progress }));
}

/** Math-hints info data + minimize state, logic side (#3/#4). The UI
 *  renders from this; minimizing is a persisted preference. */
export function updateMathHintsInfo(minimized) {
    if (typeof minimized === 'boolean') {
        setGameState(s => ({ ...s, mathHintsMinimized: minimized }));
    }
    return getMathHintsInfo(getGameState());
}
export { getMathHintsInfo };

/** Stop every game timer (chaos / double chaos / blitz / bot). */
export function stopAllTimers() {
    const state = _internalGameState();
    for (const field of TIMER_FIELDS) {
        if (state[field] !== null && state[field] !== undefined) {
            clearInterval(state[field]);
            clearTimeout(state[field]);
        }
    }
    setGameState(s => ({
        ...s,
        chaosCountdownInterval: null, chaosTimeout: null,
        blitzInterval: null, blitzTimeout: null, botInterval: null, botTimeout: null,
        chaosStarted: false, blitzStarted: false
    }));
}

/** Mark the game finished and stop all timers. Idempotent. */
function endGame() {
    stopAllTimers();
    setGameState(s => ({ ...s, gameOver: true, botTurn: false }));
}

function unlockTierIfQualified(name, context) {
    const tier = evaluateAchievementTier(name, context);
    if (tier) unlockAchievement(_internalGameState(), name, tier);
    return tier;
}

/**
 * Handle a player guess, including validation, feedback, and state updates.
 * Validation happens before any timer starts, and guesses after the game
 * has ended are rejected so score/stats cannot be farmed.
 * @returns {object} Result object with type/message and additional info.
 */
export function handleGuess() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    if (state.isTransitioning) {
        return { type: 'ui-error', message: 'Please wait for the new round to start...' };
    }
    if (state.gameMode !== 'practice' && state.gameMode !== 'breakthebot' &&
        Number.isFinite(state.attemptsLeft) && state.attemptsLeft <= 0) {
        return { type: 'ui-error', message: 'Please wait for the new round to start...' };
    }
    if ((state.gameMode === 'bot' || state.gameMode === 'breakthebot') && state.botTurn) {
        return { type: 'error', message: 'Wait for your turn!' };
    }

    const input = typeof document !== 'undefined'
        ? document.getElementById('guessInput') : null;
    const parsed = parseGuessInput(input ? input.value : '', state.minRange, state.maxRange);
    if (!parsed.ok) {
        if (parsed.reason === 'out-of-range') {
            return { type: 'error', message: `Please enter a valid number between ${state.minRange} and ${state.maxRange}.` };
        }
        return { type: 'error', message: 'Please enter a valid number.' };
    }
    const guess = parsed.value;

    // First valid guess: start the clock and any mode timer.
    if (!state.startTime) {
        setGameState(s => ({ ...s, startTime: Date.now() }));
    }
    if (state.gameMode === 'blitz' && !state.blitzStarted) startBlitzTimer();
    if (state.gameMode === 'chaos' && !state.chaosStarted) startChaosTimer();
    if (state.gameMode === 'doublechaos' && !state.chaosStarted) startDoubleChaosTimer();

    const number = getCurrentNumber();
    const guessHistory = state.guessHistory || [];
    const attemptNumber = guessHistory.length + 1;
    const min = state.minRange;
    const max = state.maxRange;
    const range = max - min;

    if (state.gameMode !== 'practice' && state.gameMode !== 'breakthebot') {
        setGameState(s => ({
            ...s,
            attemptsLeft: s.attemptsLeft - 1,
            stats: { ...s.stats, totalAttempts: s.stats.totalAttempts + 1 }
        }));
    } else {
        setGameState(s => ({
            ...s,
            stats: { ...s.stats, totalAttempts: s.stats.totalAttempts + 1 }
        }));
    }

    const isWin = guess === number;
    const easterEggMessage = evaluateEasterEggs(guess, number, isWin, attemptNumber, state.usedHelp);
    if (easterEggMessage) {
        if (typeof document !== 'undefined') {
            import('./ui.js').then(mod => mod.showEasterEgg(easterEggMessage)).catch(() => {});
        }
    }

    let guessType = '';
    let feedback = '';
    let hot = false, cold = false, heat = null, direction = null;
    if (isWin) {
        guessType = 'correct';
        heat = 'correct';
    } else {
        const fb = getGuessFeedback({
            guess, secret: number, minRange: min, maxRange: max,
            reverse: state.gameMode === 'reverse'
        });
        feedback = fb.message;
        hot = fb.hot; cold = fb.cold; heat = fb.heat; direction = fb.direction;
        guessType = fb.guessType;
        if (state.gameMode === 'math') {
            const hint = getNextMathHint(number, state.mathHintsShown || [],
                { minRange: min, maxRange: max });
            if (hint) {
                feedback += ` · ${hint.text}`;
                setGameState(s => ({ ...s,
                    mathHintsShown: [...(s.mathHintsShown || []), hint.id],
                    currentMathHint: hint }));
            } else {
                feedback += ' · All math hints shown';
            }
        }
    }

    // Every valid guess (including the winning/losing one) enters history.
    setGameState(s => ({ ...s, guessHistory: [...guessHistory,
        { value: guess, type: guessType, heat, direction, stale: false }] }));
    if (state.gameMode === 'daily' && !isWin) persistDailyProgress();

    if (isWin) {
        if (state.gameMode === 'streak') return handleStreakWin();
        return handleWin();
    }

    const newState = getGameState();
    if (newState.gameMode === 'streak' && newState.attemptsLeft === 0) {
        return handleStreakLoss();
    }
    if (newState.gameMode !== 'practice' && newState.gameMode !== 'breakthebot' &&
        Number.isFinite(newState.attemptsLeft) && newState.attemptsLeft <= 0) {
        return handleLoss();
    }
    if (newState.gameMode === 'bot' || newState.gameMode === 'breakthebot') {
        setGameState(s => ({ ...s, botTurn: true }));
    }
    return { type: 'hint', message: feedback, hot, cold, guessType, heat, direction,
        reverse: state.gameMode === 'reverse',
        attemptsLeft: getGameState().attemptsLeft };
}

export function handleWin() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const realState = _internalGameState();
    const numGuesses = (realState.guessHistory || []).length || 1;
    const winTime = elapsedSeconds(realState.startTime);
    const usedHelp = realState.usedHelp;
    const hintsUsed = realState.hintsUsed || 0;
    const mode = realState.gameMode;
    // Daily ignores difficulty everywhere, including scoring.
    const difficulty = mode === 'daily' ? 'easy' : realState.difficulty;
    const history = realState.guessHistory || [];
    endGame();

    if (mode === 'practice') {
        return { type: 'success', message: 'Congratulations! You guessed the number!',
            numGuesses, winTime, mode, score: 0,
            victoryFeedback: getVictoryFeedback({ numGuesses, winTime }) };
    }

    const rangeSize = realState.maxRange - realState.minRange + 1;
    const score = calculateScore({ numGuesses, winTime, usedHelp, difficulty });
    const efficiency = calculateEfficiency(numGuesses, realState.maxAttempts, winTime, difficulty);
    // #2: compare against the best BEFORE this game updates it, so a
    // first game is a New Personal Best and never "Tied" with itself.
    const personalBest = comparePersonalBest(
        (realState.stats.bestByMode || {})[mode], score);

    setGameState(s => ({ ...s, stats: { ...s.stats,
        gamesPlayed: s.stats.gamesPlayed + 1,
        gamesWon: s.stats.gamesWon + 1 } }));
    recordModePlayed(mode);
    updatePerfectGamesCounter(numGuesses, winTime, usedHelp);
    updatePersonalBests(mode, score, winTime, efficiency);
    updateAdvancedStats(mode, difficulty, true, winTime, numGuesses, score);
    updateRanking(calculateExperience(true, score, difficulty, numGuesses, winTime));

    setGameState(s => {
        const prevBest = s.stats.bestScore;
        const gamesWon = s.stats.gamesWon;
        const prevAvg = s.stats.avgWinTime || 0;
        const prevModesWon = s.stats.modesWon || {};
        return { ...s, stats: { ...s.stats,
            bestScore: Math.max(prevBest === Infinity || prevBest == null ? 0 : prevBest, score),
            bestByMode: { ...s.stats.bestByMode,
                [mode]: Math.max(personalBest.previousBest || 0, score) },
            totalScore: (s.stats.totalScore || 0) + score,
            avgWinTime: gamesWon > 0
                ? ((prevAvg * (gamesWon - 1)) + winTime) / gamesWon : winTime,
            modesWon: { ...prevModesWon, [mode]: (prevModesWon[mode] || 0) + 1 }
        } };
    });

    // #12: a Daily started before UTC midnight is saved under its start day.
    const dailyDate = mode === 'daily' ? (realState.dailyDate || dailyDateString()) : null;
    if (mode === 'daily') updateDailyStats(true, dailyDate);

    const after = _internalGameState();
    let coldStreak = 0;
    for (let i = history.length - 2; i >= 0 &&
        (history[i].type === 'cold' || history[i].type === 'freezing'); i--) coldStreak++;

    const context = {
        mode, difficulty: realState.difficulty, numGuesses,
        maxAttempts: realState.maxAttempts, usedHelp, hintsUsed, score, winTime,
        range: rangeSize, streak: after.streakCurrent || 0,
        gamesWon: after.stats.gamesWon, perfectGames: after.stats.perfectGames || 0,
        daysWon: after.stats.dailyStats ? after.stats.dailyStats.daysWon : 0,
        dailyStreak: dailyStreakDisplay(after.stats.dailyStats),
        mathWins: (after.stats.modesWon || {}).math || 0,
        coldStreak,
        modesWonCount: Object.keys(after.stats.modesWon || {}).length
    };
    unlockWinAchievements(context);

    if (mode === 'daily') {
        saveDailyResult({ win: true, attempts: numGuesses, number: getCurrentNumber(),
            time: winTime, date: dailyDate, maxAttempts: DAILY_ATTEMPTS,
            trail: history.map(h => h.heat || h.type) });
    }

    const victoryFeedback = getVictoryFeedback({ numGuesses, winTime });
    const nextAchievement = findNextAchievement(getGameState());
    const nearAchievement = getNearAchievementTracker(getGameState());
    setGameState(s => ({ ...s, lastPersonalBest: personalBest,
        lastVictoryFeedback: victoryFeedback, nextAchievement, nearAchievement }));

    return {
        type: 'success',
        message: `Congratulations! You guessed the number!<br><b>Score: ${score}</b>`,
        numGuesses, winTime, mode, score, personalBest, victoryFeedback,
        nextAchievement, nearAchievement
    };
}

/** Generic + mode-specific win achievements from one context. */
function unlockWinAchievements(context) {
    const { mode } = context;
    for (const name of [
        'First Win', 'Total Wins', 'Sharp Shooter', 'Lucky Guess', 'Persistent',
        'Never Give Up', 'Help Seeker', 'Perfect Score', 'Range Master',
        'Speed Demon', 'Perfect Game', 'Comeback King', 'All Rounder'
    ]) unlockTierIfQualified(name, context);
    if (mode === 'bot' || mode === 'breakthebot') {
        const byDifficulty = { easy: 'Bot Buster (Easy)', medium: 'Bot Buster (Medium)',
            hard: 'Bot Buster (Hard)', chaos: 'Bot Buster (Chaos)' };
        unlockTierIfQualified(byDifficulty[context.difficulty], context);
        if (mode === 'breakthebot') unlockTierIfQualified('Break the Bot', context);
    }
    if (mode === 'doublechaos') {
        unlockTierIfQualified('Double Chaos', context);
        const byDifficulty = { easy: 'Into the Storm', medium: 'Chaos Handler',
            hard: 'Master of Mayhem', chaos: 'Lord of the Double Chaos' };
        unlockTierIfQualified(byDifficulty[context.difficulty], context);
    }
    if (mode === 'math') unlockTierIfQualified('Math Whiz', context);
    if (mode === 'daily') unlockTierIfQualified('Daily Champion', context);
    if (mode === 'chaos') unlockTierIfQualified('Chaos Master', context);
    if (mode === 'blitz') unlockTierIfQualified('Blitz Champion', context);
    if (mode === 'sudden') unlockTierIfQualified('Sudden Death', context);
    if (mode === 'reverse') unlockTierIfQualified('Reverse Master', context);
    if (mode === 'streak') unlockTierIfQualified('Perfect Streak', context);
}

export function handleLoss() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const realState = _internalGameState();
    const lossTime = elapsedSeconds(realState.startTime);
    const numGuesses = (realState.guessHistory || []).length;
    const mode = realState.gameMode;
    const difficulty = mode === 'daily' ? 'easy' : realState.difficulty;
    endGame();

    if (mode !== 'practice') {
        setGameState(s => ({ ...s, stats: { ...s.stats,
            gamesPlayed: s.stats.gamesPlayed + 1 } }));
        recordModePlayed(mode);
        updateAdvancedStats(mode, difficulty, false, lossTime, numGuesses, 0);
        updateRanking(calculateExperience(false, 0, difficulty, numGuesses, lossTime));
    }

    if (mode === 'daily') {
        const dailyDate = realState.dailyDate || dailyDateString();
        updateDailyStats(false, dailyDate);
        saveDailyResult({
            win: false, attempts: numGuesses, number: getCurrentNumber(), time: lossTime,
            date: dailyDate, maxAttempts: DAILY_ATTEMPTS,
            trail: (realState.guessHistory || []).map(h => h.heat || h.type)
        });
    }

    const nextAchievement = findNextAchievement(getGameState());
    const nearAchievement = getNearAchievementTracker(getGameState());
    setGameState(s => ({ ...s, nextAchievement, nearAchievement }));

    return {
        type: 'error',
        message: `Game Over! The number was ${getCurrentNumber()}`,
        numGuesses, mode, time: lossTime, nextAchievement, nearAchievement
    };
}

/**
 * Bank a finished Streak run into global stats (#17): XP, personal
 * bests, best-by-mode, per-mode stats and favorite-mode tracking all
 * count, on a completed run and on a lost run alike.
 */
function bankStreakRun({ completed, score, totalGuesses, totalTime, roundsWon }) {
    const efficiency = calculateEfficiency(totalGuesses, 12 * 11, totalTime, 'easy');
    const personalBest = comparePersonalBest(
        (_internalGameState().stats.bestByMode || {}).streak, score);
    setGameState(s => {
        const gamesWon = s.stats.gamesWon + (completed ? 1 : 0);
        const prevAvg = s.stats.avgWinTime || 0;
        return { ...s, stats: { ...s.stats,
            gamesPlayed: s.stats.gamesPlayed + 1,
            gamesWon,
            bestScore: Math.max(
                s.stats.bestScore === Infinity || s.stats.bestScore == null ? 0 : s.stats.bestScore,
                score),
            bestByMode: { ...s.stats.bestByMode,
                streak: Math.max(personalBest.previousBest || 0, score) },
            totalScore: (s.stats.totalScore || 0) + score,
            avgWinTime: completed && gamesWon > 0
                ? ((prevAvg * (gamesWon - 1)) + totalTime) / gamesWon : prevAvg,
            modesWon: completed
                ? { ...(s.stats.modesWon || {}), streak: ((s.stats.modesWon || {}).streak || 0) + 1 }
                : (s.stats.modesWon || {}),
            streak: { ...(s.stats.streak || {}),
                runsPlayed: ((s.stats.streak || {}).runsPlayed || 0) + 1,
                runsWon: ((s.stats.streak || {}).runsWon || 0) + (completed ? 1 : 0),
                bestStreak: Math.max((s.stats.streak || {}).bestStreak || 0, roundsWon) }
        } };
    });
    recordModePlayed('streak');
    updatePersonalBests('streak', score, totalTime, efficiency, { scoreOnly: !completed });
    updateAdvancedStats('streak', 'easy', completed, totalTime, totalGuesses, score);
    updateRanking(calculateExperience(completed, score, 'easy', totalGuesses, totalTime));
    return personalBest;
}

export function handleStreakWin() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const streak = (state.streakCurrent || 0) + 1;
    const numGuesses = (state.guessHistory || []).length || 1;
    const winTime = elapsedSeconds(state.startTime);
    const roundScore = calculateScore({ numGuesses, winTime,
        usedHelp: state.usedHelp, difficulty: 'easy' });
    const runScore = (state.streakRunScore || 0) + roundScore;
    const runGuesses = (state.streakRunGuesses || 0) + numGuesses;
    const runTime = (state.streakRunTime || 0) + winTime;
    // #18: Games Played counts rounds played; Games Won counts rounds won.
    setGameState(s => ({ ...s,
        streakCurrent: streak,
        streakRunScore: runScore, streakRunGuesses: runGuesses, streakRunTime: runTime,
        stats: { ...s.stats, streak: {
            ...(s.stats.streak || {}),
            gamesPlayed: ((s.stats.streak || {}).gamesPlayed || 0) + 1,
            gamesWon: ((s.stats.streak || {}).gamesWon || 0) + 1,
            current: streak,
            bestStreak: Math.max((s.stats.streak || {}).bestStreak || 0, streak)
        } }
    }));
    unlockTierIfQualified('Streak Master', { streak });

    if (streak >= 12) {
        endGame();
        const personalBest = bankStreakRun({ completed: true, score: runScore,
            totalGuesses: runGuesses, totalTime: runTime, roundsWon: streak });
        const after = _internalGameState();
        unlockWinAchievements({
            mode: 'streak', difficulty: after.difficulty, numGuesses: runGuesses,
            maxAttempts: Infinity, usedHelp: after.usedHelp,
            hintsUsed: after.hintsUsed || 0, score: runScore, winTime: runTime,
            range: after.maxRange - after.minRange + 1, streak,
            gamesWon: after.stats.gamesWon,
            perfectGames: after.stats.perfectGames || 0,
            daysWon: after.stats.dailyStats?.daysWon || 0,
            dailyStreak: dailyStreakDisplay(after.stats.dailyStats),
            mathWins: (after.stats.modesWon || {}).math || 0, coldStreak: 0,
            modesWonCount: Object.keys(after.stats.modesWon || {}).length
        });
        const victoryFeedback = getVictoryFeedback({ numGuesses: runGuesses, winTime: runTime });
        const nextAchievement = findNextAchievement(getGameState());
        const nearAchievement = getNearAchievementTracker(getGameState());
        setGameState(s => ({ ...s, lastPersonalBest: personalBest,
            lastVictoryFeedback: victoryFeedback, nextAchievement, nearAchievement }));
        return {
            type: 'success',
            message: 'Amazing! You completed the Streak Mode! 🏆',
            completed: true, numGuesses: runGuesses, winTime: runTime,
            mode: 'streak', score: runScore, personalBest, victoryFeedback,
            nextAchievement, nearAchievement
        };
    }

    const next = streakRoundSettings(streak + 1);
    setGameState(s => ({ ...s,
        streakMaxRange: next.maxRange, maxRange: next.maxRange,
        maxAttempts: next.maxAttempts, attemptsLeft: next.maxAttempts }));
    startNextStreakRound();

    const updatedState = getGameState();
    return {
        type: 'success',
        message: `Correct! Round ${updatedState.streakCurrent} of 12 won — next round ${updatedState.streakCurrent + 1} of 12.<br>New range: 1-${updatedState.maxRange}<br>Guesses: ${updatedState.attemptsLeft}`,
        continueStreak: true, score: runScore
    };
}

export function handleStreakLoss() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const numGuesses = (state.guessHistory || []).length;
    const lossTime = elapsedSeconds(state.startTime);
    const roundsWon = state.streakCurrent || 0;
    endGame();
    // The lost round counts as a round played (#18), and the run's
    // score/XP/per-mode stats are still banked (#17).
    setGameState(s => ({ ...s, stats: { ...s.stats, streak: {
        ...(s.stats.streak || {}),
        gamesPlayed: ((s.stats.streak || {}).gamesPlayed || 0) + 1,
        current: 0,
        bestStreak: Math.max((s.stats.streak || {}).bestStreak || 0, roundsWon)
    } } }));
    const personalBest = bankStreakRun({ completed: false,
        score: state.streakRunScore || 0,
        totalGuesses: (state.streakRunGuesses || 0) + numGuesses,
        totalTime: (state.streakRunTime || 0) + lossTime,
        roundsWon });
    const nextAchievement = findNextAchievement(getGameState());
    const nearAchievement = getNearAchievementTracker(getGameState());
    setGameState(s => ({ ...s, lastPersonalBest: personalBest,
        nextAchievement, nearAchievement }));
    return {
        type: 'error',
        message: `Game Over! You won ${roundsWon} of 12 streak rounds.`,
        numGuesses, mode: 'streak', time: lossTime,
        score: state.streakRunScore || 0, personalBest,
        nextAchievement, nearAchievement
    };
}

/**
 * Hint (#7/#8/#30): at most MAX_HINTS per game, each in a shrinking
 * window placed at a random offset (never centered on the secret).
 * The first hint is free; every further hint costs 1 attempt (so
 * repeated hints can't replace guessing), except in unlimited modes.
 * Sudden Death's single free hint covers half the span — helpful,
 * not near-certain. A paid hint is refused when it would leave no
 * attempt to guess with.
 */
export function handleHelp() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'error', message: 'This game is over. Start a new game to play again.' };
    }
    const hintsUsed = state.hintsUsed || 0;
    if (hintsUsed >= MAX_HINTS) {
        return { type: 'error', message: `No hints left — maximum ${MAX_HINTS} per game.`,
            hintsUsed, attemptsLeft: state.attemptsLeft };
    }
    const unlimited = !Number.isFinite(state.attemptsLeft);
    const cost = (!unlimited && hintsUsed >= HINT_FREE_COUNT) ? HINT_ATTEMPT_COST : 0;
    if (cost > 0 && state.attemptsLeft <= cost) {
        return { type: 'error',
            message: 'Not enough attempts left for another hint — keep one to guess with!',
            hintsUsed, attemptsLeft: state.attemptsLeft };
    }
    const hintNumber = hintsUsed + 1;
    const { lowerBound, upperBound } = hintRangeFor({
        secret: getCurrentNumber(), minRange: state.minRange,
        maxRange: state.maxRange, hintNumber, mode: state.gameMode
    });
    setGameState(s => ({ ...s,
        usedHelp: true,
        hintsUsed: hintNumber,
        attemptsLeft: unlimited ? s.attemptsLeft : s.attemptsLeft - cost,
        startTime: s.startTime || Date.now(),
        stats: { ...s.stats, hintsUsed: (s.stats.hintsUsed || 0) + 1 }
    }));
    if (state.gameMode === 'daily') persistDailyProgress();
    const costNote = cost > 0 ? ` (−${cost} attempt)` : '';
    return {
        type: 'hint',
        message: `The number is between ${lowerBound} and ${upperBound}${costNote}`,
        lowerBound, upperBound, hintsUsed: hintNumber,
        hintsLeft: MAX_HINTS - hintNumber, attemptCost: cost,
        attemptsLeft: getGameState().attemptsLeft
    };
}

export function generateNumber() {
    const state = getGameState();
    if (state.gameMode === 'daily') {
        return dailyNumberForDate(state.dailyDate || dailyDateString());
    }
    const min = state.minRange;
    const max = state.gameMode === 'streak' ? (state.streakMaxRange || state.maxRange) : state.maxRange;
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Same secret for every player on the same UTC day, any difficulty. */
export function generateDailyNumber(date = new Date()) {
    return dailyNumberForDate(dailyDateString(date));
}

export function isPrime(num) { return isPrimeNumber(num); }

/** Next unused math hint for the secret (#32); null when exhausted. */
export function getMathHint(number) {
    const state = getGameState();
    const hint = getNextMathHint(number, state.mathHintsShown || [],
        { minRange: state.minRange, maxRange: state.maxRange });
    return hint ? hint.text : 'All math hints shown';
}

export function startNewGame(options = {}) {
    stopAllTimers();
    const prev = getGameState();
    const mode = prev.gameMode;
    const difficulty = prev.difficulty; // mode switches keep difficulty (#34)
    const { minRange, maxRange, maxAttempts, timeLeft } =
        getModeSettings(mode, difficulty);
    const dailyDate = mode === 'daily' ? dailyDateString() : null;

    setGameState(s => ({
        ...s,
        gameOver: false,
        // Clock starts at game start (#29); win time is also min 1s.
        startTime: Date.now(),
        chaosStarted: false,
        blitzStarted: false,
        isTransitioning: false,
        usedHelp: false,
        hintsUsed: 0,
        achievementsEarnedThisRound: [],
        guessHistory: [],
        botTurn: mode === 'bot',
        botWon: false,
        botGuessedNumbers: new Set(),
        botGuesses: [],
        botGuessCount: 0,
        minRange, maxRange, maxAttempts,
        attemptsLeft: maxAttempts,
        botMin: minRange,
        botMax: maxRange,
        streakCurrent: mode === 'streak' ? 0 : s.streakCurrent,
        streakMaxRange: mode === 'streak' ? maxRange : s.streakMaxRange,
        streakRunScore: mode === 'streak' ? 0 : s.streakRunScore,
        streakRunGuesses: mode === 'streak' ? 0 : s.streakRunGuesses,
        streakRunTime: mode === 'streak' ? 0 : s.streakRunTime,
        dailyDate,
        dailyProgress: null,
        stats: { ...s.stats,
            dailyStats: normalizeDailyStats(s.stats.dailyStats) },
        mathHintsShown: [],
        currentMathHint: null,
        lastPersonalBest: null,
        lastVictoryFeedback: null,
        timeLeft
    }));

    if (mode === 'daily') {
        const existing = getDailyResult(dailyDate);
        if (existing) {
            setGameState(s => ({ ...s, gameOver: true,
                currentNumber: dailyNumberForDate(dailyDate) }));
            notifyUI();
            return { type: 'daily_already_played', result: existing };
        }
        // #5: restore today's in-progress guesses/attempts/hints.
        const progress = getDailyProgress(dailyDate);
        if (progress) {
            setGameState(s => ({ ...s,
                guessHistory: progress.guessHistory || [],
                attemptsLeft: progress.attemptsLeft ?? DAILY_ATTEMPTS,
                hintsUsed: progress.hintsUsed || 0,
                usedHelp: Boolean(progress.usedHelp),
                dailyProgress: progress,
                startTime: Date.now() - (progress.elapsedMs || 0),
                currentNumber: dailyNumberForDate(dailyDate)
            }));
            resetEasterEggTracking();
            notifyUI();
            return { type: 'daily_restored', progress };
        }
    }

    const newNumber = options.seed ? seededNumber(options.seed, minRange, maxRange) : generateNumber();
    setGameState(s => ({ ...s, currentNumber: newNumber }));
    resetEasterEggTracking();
    notifyUI();
    return { type: 'new_game', number: newNumber };
}

/**
 * Chaos: one consistent behavior — a visible 15s countdown; when it
 * reaches zero the secret number changes and the countdown restarts.
 * There is no parallel lose-timer: you lose only by running out of attempts.
 */
export function startChaosTimer() {
    const state = getGameState();
    if (isGameOver(state) || state.chaosStarted) return;
    let timeLeft = CHAOS_INTERVAL_MS / 1000;
    const countdownInterval = setInterval(() => {
        if (isGameOver(getGameState())) {
            clearInterval(countdownInterval);
            return;
        }
        timeLeft--;
        if (timeLeft <= 0) {
            const newNumber = generateNumber();
            // Guesses against the old secret are marked stale (#28).
            setGameState(s => ({ ...s, currentNumber: newNumber,
                guessHistory: markGuessesStale(s.guessHistory) }));
            timeLeft = CHAOS_INTERVAL_MS / 1000;
            setFeedback('The secret number has changed!', 'hint');
        }
        setGameState(s => ({ ...s, timeLeft }));
        notifyUI();
    }, 1000);
    setGameState(s => ({
        ...s, chaosStarted: true, chaosCountdownInterval: countdownInterval,
        chaosTimeout: null, timeLeft
    }));
    notifyUI();
}

/**
 * Double Chaos: visible 15s countdown; at zero both the range and the
 * secret number change. Losing happens only via exhausted attempts.
 */
export function startDoubleChaosTimer() {
    const state = getGameState();
    if (isGameOver(state) || state.chaosStarted) return;
    let timeLeft = CHAOS_INTERVAL_MS / 1000;

    function setNewRangeAndNumber() {
        const currentState = getGameState();
        if (isGameOver(currentState)) return;
        const settings = getModeSettings('doublechaos', currentState.difficulty);
        const fullMax = settings.maxRange;
        let min = Math.floor(Math.random() * (fullMax - 10)) + 1;
        let max = Math.floor(Math.random() * (fullMax - min + 1)) + min;
        if (max - min < 10) max = Math.min(fullMax, min + 10);
        if (max > fullMax) max = fullMax;
        setGameState(s => ({
            ...s,
            minRange: min,
            maxRange: max,
            // #11: a new range/secret means a fresh set of attempts.
            maxAttempts: settings.maxAttempts,
            attemptsLeft: settings.maxAttempts,
            guessHistory: markGuessesStale(s.guessHistory),
            currentNumber: Math.floor(Math.random() * (max - min + 1)) + min
        }));
        setFeedback('The range and number have changed! Attempts reset.', 'hint');
        notifyUI();
    }

    const countdownInterval = setInterval(() => {
        if (isGameOver(getGameState())) {
            clearInterval(countdownInterval);
            return;
        }
        timeLeft--;
        if (timeLeft <= 0) {
            setNewRangeAndNumber();
            timeLeft = CHAOS_INTERVAL_MS / 1000;
        }
        setGameState(s => ({ ...s, timeLeft }));
        notifyUI();
    }, 1000);

    setGameState(s => ({
        ...s, chaosStarted: true, chaosCountdownInterval: countdownInterval,
        chaosTimeout: null, timeLeft
    }));
    notifyUI();
}

/** Blitz: visible 30s countdown, restarted fresh every game. */
export function startBlitzTimer() {
    const state = getGameState();
    if (isGameOver(state) || state.blitzStarted) return;
    let timeLeft = BLITZ_TIME_SEC;
    const interval = setInterval(() => {
        if (isGameOver(getGameState())) {
            clearInterval(interval);
            return;
        }
        timeLeft--;
        setGameState(s => ({ ...s, timeLeft: Math.max(0, timeLeft) }));
        notifyUI();
        if (timeLeft <= 0) {
            clearInterval(interval);
            handleBlitzTimeout();
        }
    }, 1000);
    setGameState(s => ({
        ...s, blitzStarted: true, blitzInterval: interval, blitzTimeout: null, timeLeft
    }));
    notifyUI();
}

export function handleBlitzTimeout() {
    if (isGameOver(getGameState())) return;
    const lossResult = handleLoss();
    setFeedback("Time's up! You lost.", 'error');
    disablePlayControls();
    if (typeof document !== 'undefined') import('./ui.js').then(mod => {
        const state = getGameState();
        mod.showEnhancedGameOverScreen({
            score: 0,
            winTime: BLITZ_TIME_SEC,
            numGuesses: lossResult.numGuesses || 0,
            achievements: [],
            win: false,
            mode: 'blitz',
            difficulty: state.difficulty,
            usedHelp: state.usedHelp,
            targetNumber: getCurrentNumber(),
            guessHistory: state.guessHistory || [],
            minRange: state.minRange,
            maxRange: state.maxRange,
            scoreDetails: null,
            nextAchievement: lossResult.nextAchievement,
            nearAchievement: lossResult.nearAchievement
        });
        mod.saveToLocalStorage();
    }).catch(() => {});
}

export function breakTheBotTakeTurn() {
    const state = getGameState();
    if ((state.gameMode !== 'breakthebot' && state.gameMode !== 'bot') ||
        state.botTurn === false || isGameOver(state)) {
        return null;
    }

    const guessed = state.botGuessedNumbers instanceof Set
        ? state.botGuessedNumbers
        : new Set(state.botGuessedNumbers || []);
    const min = state.minRange;
    const max = state.maxRange;
    const number = getCurrentNumber();
    const botGuess = chooseBotGuess({
        minRange: min, maxRange: max,
        botMin: state.botMin || min, botMax: state.botMax || max,
        guessed, difficulty: state.difficulty
    });
    const fb = getGuessFeedback({
        guess: botGuess, secret: number, minRange: min, maxRange: max
    });
    const guessType = fb.guessType;
    const feedback = fb.correct ? 'Bot found it!' : fb.message;

    setGameState(s => ({
        ...s,
        botGuessedNumbers: new Set([...guessed, botGuess]),
        botGuessCount: (s.botGuessCount || 0) + 1,
        botGuesses: [...(s.botGuesses || []), { value: botGuess, type: guessType, heat: fb.heat, direction: fb.direction }],
        ...updateBotBounds({ botMin: s.botMin || min, botMax: s.botMax || max,
            minRange: min, maxRange: max, botGuess, secret: number })
    }));

    if (botGuess === number) {
        const lossTime = elapsedSeconds(state.startTime);
        const numGuesses = (state.guessHistory || []).length;
        endGame();
        setGameState(s => ({ ...s, botWon: true,
            stats: { ...s.stats, gamesPlayed: s.stats.gamesPlayed + 1 } }));
        recordModePlayed('breakthebot');
        updateAdvancedStats('breakthebot', state.difficulty, false, lossTime, numGuesses, 0);
        updateRanking(calculateExperience(false, 0, state.difficulty, numGuesses, lossTime));
        const nextAchievement = findNextAchievement(getGameState());
        const nearAchievement = getNearAchievementTracker(getGameState());
        setGameState(s => ({ ...s, nextAchievement, nearAchievement }));
        setFeedback('The bot found the number! You lost.', 'error');
        disablePlayControls();
        if (typeof document !== 'undefined') import('./ui.js').then(mod => {
            const s = getGameState();
            mod.showEnhancedGameOverScreen({
                score: 0,
                winTime: elapsedSeconds(s.startTime),
                numGuesses: (s.guessHistory || []).length,
                achievements: [],
                win: false,
                mode: s.gameMode,
                difficulty: s.difficulty,
                usedHelp: s.usedHelp,
                targetNumber: getCurrentNumber(),
                guessHistory: s.guessHistory || [],
                minRange: s.minRange,
                maxRange: s.maxRange,
                scoreDetails: null,
                nextAchievement: s.nextAchievement,
                nearAchievement: s.nearAchievement
            });
            mod.saveToLocalStorage();
        }).catch(() => {});
        return { type: 'bot_won', guess: botGuess };
    }
    setGameState(s => ({ ...s, botTurn: false }));
    return { type: 'bot_guess', guess: botGuess, feedback, guessType };
}

export const botTakeTurn = breakTheBotTakeTurn;

export function getTodayKey(dateStr = dailyDateString()) {
    return dailyResultKey(dateStr);
}

export function saveDailyResult(result) {
    const date = result.date || dailyDateString();
    setItem(dailyResultKey(date), { ...result, date });
    clearDailyProgress(date);
}

export function getDailyResult(dateStr = dailyDateString()) {
    return getItem(dailyResultKey(dateStr)) || null;
}

export function showDailyResultMessage(result) {
    return { type: 'daily_result', result };
}

/**
 * Daily stats, once per UTC day, recorded under the day the game
 * STARTED (#12). A win extends the streak only if the previous win
 * was the day before that start day; a missed day resets it (#13).
 */
export function updateDailyStats(win, dateStr) {
    const state = getGameState();
    if (state.gameMode !== 'daily') return;
    const day = dateStr || state.dailyDate || dailyDateString();
    const stats = normalizeDailyStats(state.stats.dailyStats, day);
    if (stats.lastPlayedDate === day) return;
    const yesterday = dailyDateString(new Date(Date.parse(`${day}T00:00:00Z`) - 86400000));
    const currentStreak = win
        ? (stats.lastWinDate === yesterday ? (stats.currentStreak || 0) + 1 : 1)
        : 0;
    setGameState(s => ({ ...s, stats: { ...s.stats, dailyStats: {
        ...stats,
        daysPlayed: (stats.daysPlayed || 0) + 1,
        daysWon: (stats.daysWon || 0) + (win ? 1 : 0),
        currentStreak,
        maxStreak: Math.max(stats.maxStreak || 0, currentStreak),
        lastWinDate: win ? day : stats.lastWinDate,
        lastPlayedDate: day
    } } }));
}

export function getGuessHistory() {
    return getGameState().guessHistory || [];
}

export function setGuessHistory(history) {
    setGameState(s => ({ ...s, guessHistory: history }));
}

export function startNextStreakRound() {
    const state = getGameState();
    const newNumber = Math.floor(Math.random() * ((state.streakMaxRange || 100) - state.minRange + 1)) + state.minRange;
    setGameState(s => ({
        ...s,
        currentNumber: newNumber,
        gameOver: false,
        startTime: Date.now(),
        usedHelp: false,
        hintsUsed: 0,
        mathHintsShown: [],
        currentMathHint: null,
        guessHistory: []
    }));
    resetEasterEggTracking();
}

export function updatePerfectGamesCounter(numGuesses, winTime, usedHelp) {
    if (!isPerfectGame(numGuesses, winTime, usedHelp)) return false;
    setGameState(s => ({
        stats: { ...s.stats, perfectGames: (s.stats.perfectGames || 0) + 1 }
    }));
    return true;
}
