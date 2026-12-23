import { getGameState, setGameState, _internalGameState, getCurrentNumber } from './state.js';
import { unlockAchievement } from './achievements.js';
import { getItem, setItem } from './storage.js';
import { CHAOS_INTERVAL_MS, BLITZ_TIME_SEC, DEFAULT_RANGES } from './config.js';
import {
    parseGuessInput, isGameOver, calculateScore as calculateScorePure,
    isPerfectGame as isPerfectGamePure, dailyDateString, dailyNumberForDate,
    evaluateAchievementTier, DAILY_MIN, DAILY_MAX, DAILY_ATTEMPTS
} from './logic.js';
import {
    updatePersonalBests,
    updateAdvancedStats,
    updateRanking,
    calculateExperience,
    calculateEfficiency
} from './statsManager.js';
import { evaluateEasterEggs, resetEasterEggTracking } from './easterEggs.js';

export const calculateScore = calculateScorePure;
export const isPerfectGame = isPerfectGamePure;

const TIMER_FIELDS = [
    'chaosInterval', 'chaosCountdownInterval', 'chaosTimeout',
    'blitzInterval', 'blitzTimeout', 'botInterval', 'botTimeout'
];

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
        chaosInterval: null, chaosCountdownInterval: null, chaosTimeout: null,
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

    const input = document.getElementById('guessInput');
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
        import('./ui.js').then(mod => mod.showEasterEgg(easterEggMessage));
    }

    let guessType = '';
    let feedback = '';
    let hot = false, cold = false;
    if (isWin) {
        guessType = 'correct';
    } else {
        const diff = Math.abs(guess - number);
        let direction = '';
        if (guess < number && guess < max) direction = 'higher';
        else if (guess > number && guess > min) direction = 'lower';
        if (state.gameMode === 'reverse') {
            if (diff <= 5) {
                feedback = direction ? `Cold! Try ${direction}!` : 'Cold!';
                cold = true;
                guessType = 'cold';
            } else if (diff >= Math.floor(range * 0.3)) {
                feedback = direction ? `Hot! Try ${direction}!` : 'Hot!';
                hot = true;
                guessType = 'hot';
            } else {
                feedback = direction ? `Try ${direction}!` : 'Try again!';
                guessType = 'neutral';
            }
        } else if (diff <= 5) {
            feedback = direction ? `Hot! Try ${direction}!` : 'Hot!';
            hot = true;
            guessType = 'hot';
        } else if (diff >= Math.floor(range * 0.3)) {
            feedback = direction ? `Cold! Try ${direction}!` : 'Cold!';
            cold = true;
            guessType = 'cold';
        } else if (state.gameMode === 'math') {
            const mathHint = getMathHint(number);
            feedback = direction ? `${mathHint}. Try ${direction}!` : mathHint;
            guessType = 'neutral';
        } else {
            feedback = direction ? `Try ${direction}!` : 'Try again!';
            guessType = 'neutral';
        }
    }

    // Every valid guess (including the winning/losing one) enters history.
    setGameState(s => ({ ...s, guessHistory: [...guessHistory, { value: guess, type: guessType }] }));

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
    return { type: 'hint', message: feedback, hot, cold, guessType };
}

export function handleWin() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const realState = _internalGameState();
    const numGuesses = (realState.guessHistory || []).length || 1;
    const winTime = realState.startTime ? Math.round((Date.now() - realState.startTime) / 1000) : 0;
    const usedHelp = realState.usedHelp;
    const hintsUsed = realState.hintsUsed || 0;
    const mode = realState.gameMode;
    // Daily ignores difficulty everywhere, including scoring.
    const difficulty = mode === 'daily' ? 'easy' : realState.difficulty;
    endGame();

    if (mode === 'practice') {
        return {
            type: 'success',
            message: 'Congratulations! You guessed the number!',
            numGuesses, winTime, mode, score: 0
        };
    }

    setGameState(s => ({
        ...s,
        stats: {
            ...s.stats,
            gamesPlayed: s.stats.gamesPlayed + 1,
            gamesWon: s.stats.gamesWon + 1
        }
    }));

    updatePerfectGamesCounter(numGuesses, winTime, usedHelp);
    const rangeSize = realState.maxRange - realState.minRange + 1;
    const score = calculateScore({ numGuesses, winTime, usedHelp, difficulty });
    const efficiency = calculateEfficiency(numGuesses, realState.maxAttempts, winTime, difficulty);
    updatePersonalBests(mode, score, winTime, efficiency);
    updateAdvancedStats(mode, difficulty, true, winTime, numGuesses, score);
    updateRanking(calculateExperience(true, score, difficulty, numGuesses, winTime));

    setGameState(s => {
        const prevBest = s.stats.bestScore;
        const prevBestMode = (s.stats.bestByMode || {})[mode];
        const prevAvg = s.stats.avgWinTime || 0;
        const gamesWon = s.stats.gamesWon;
        const prevModesWon = s.stats.modesWon || {};
        return {
            ...s,
            stats: {
                ...s.stats,
                bestScore: Math.max(prevBest === Infinity || prevBest == null ? 0 : prevBest, score),
                bestByMode: {
                    ...s.stats.bestByMode,
                    [mode]: Math.max(prevBestMode === Infinity || prevBestMode == null ? 0 : prevBestMode, score)
                },
                totalScore: (s.stats.totalScore || 0) + score,
                avgWinTime: gamesWon > 0 ? ((prevAvg * (gamesWon - 1)) + winTime) / gamesWon : winTime,
                modesWon: { ...prevModesWon, [mode]: (prevModesWon[mode] || 0) + 1 }
            }
        };
    });

    if (mode === 'daily') updateDailyStats(true);

    const after = _internalGameState();
    let coldStreak = 0;
    const history = after.guessHistory || [];
    for (let i = history.length - 2; i >= 0 && history[i].type === 'cold'; i--) coldStreak++;

    const context = {
        mode, difficulty: realState.difficulty, numGuesses,
        maxAttempts: realState.maxAttempts, usedHelp, hintsUsed, score, winTime,
        range: rangeSize, streak: after.streakCurrent || 0,
        gamesWon: after.stats.gamesWon, perfectGames: after.stats.perfectGames || 0,
        daysWon: after.stats.dailyStats ? after.stats.dailyStats.daysWon : 0,
        dailyStreak: after.stats.dailyStats ? after.stats.dailyStats.currentStreak : 0,
        mathWins: (after.stats.modesWon || {}).math || 0,
        coldStreak,
        modesWonCount: Object.keys(after.stats.modesWon || {}).length
    };

    for (const name of [
        'First Win', 'Total Wins', 'Lightning Fast', 'Lucky Guess', 'Persistent',
        'Never Give Up', 'Help Seeker', 'Perfect Score', 'Range Master',
        'Speed Demon', 'Perfect Game', 'Comeback King', 'All Rounder'
    ]) {
        unlockTierIfQualified(name, context);
    }
    if (mode === 'bot' || mode === 'breakthebot') {
        const byDifficulty = {
            easy: 'Bot Buster (Easy)', medium: 'Bot Buster (Medium)',
            hard: 'Bot Buster (Hard)', chaos: 'Bot Buster (Chaos)'
        };
        unlockTierIfQualified(byDifficulty[realState.difficulty], context);
        if (mode === 'breakthebot') unlockTierIfQualified('Break the Bot', context);
    }
    if (mode === 'doublechaos') {
        unlockTierIfQualified('Double Chaos', context);
        const byDifficulty = {
            easy: 'Into the Storm', medium: 'Chaos Handler',
            hard: 'Master of Mayhem', chaos: 'Lord of the Double Chaos'
        };
        unlockTierIfQualified(byDifficulty[realState.difficulty], context);
    }
    if (mode === 'math') unlockTierIfQualified('Math Whiz', context);
    if (mode === 'daily') unlockTierIfQualified('Daily Champion', context);
    if (mode === 'chaos') unlockTierIfQualified('Chaos Master', context);
    if (mode === 'blitz') unlockTierIfQualified('Blitz Champion', context);
    if (mode === 'sudden') unlockTierIfQualified('Sudden Death', context);
    if (mode === 'reverse') unlockTierIfQualified('Reverse Master', context);

    if (mode === 'daily') {
        saveDailyResult({ win: true, attempts: numGuesses, number: getCurrentNumber(), time: winTime });
    }

    return {
        type: 'success',
        message: `Congratulations! You guessed the number!<br><b>Score: ${score}</b>`,
        numGuesses, winTime, mode, score
    };
}

export function handleLoss() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const realState = _internalGameState();
    const lossTime = realState.startTime ? Math.round((Date.now() - realState.startTime) / 1000) : 0;
    const numGuesses = (realState.guessHistory || []).length;
    const mode = realState.gameMode;
    const difficulty = mode === 'daily' ? 'easy' : realState.difficulty;
    endGame();

    setGameState(s => ({
        ...s,
        stats: { ...s.stats, gamesPlayed: s.stats.gamesPlayed + 1 }
    }));
    updateAdvancedStats(mode, difficulty, false, lossTime, numGuesses, 0);
    updateRanking(calculateExperience(false, 0, difficulty, numGuesses, lossTime));

    if (mode === 'daily') {
        updateDailyStats(false);
        saveDailyResult({
            win: false, attempts: numGuesses, number: getCurrentNumber(), time: lossTime
        });
    }

    return {
        type: 'error',
        message: `Game Over! The number was ${getCurrentNumber()}`,
        numGuesses,
        mode,
        time: lossTime
    };
}

export function handleStreakWin() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    const streak = (state.streakCurrent || 0) + 1;
    setGameState(s => ({
        ...s,
        streakCurrent: streak,
        stats: {
            ...s.stats,
            streak: {
                ...(s.stats.streak || { current: 0, max: 0, gamesPlayed: 0, gamesWon: 0, bestStreak: 0 }),
                gamesPlayed: ((s.stats.streak || {}).gamesPlayed || 0) + 1,
                bestStreak: Math.max(((s.stats.streak || {}).bestStreak || 0), streak)
            }
        }
    }));
    unlockTierIfQualified('Streak Master', { streak });

    if (streak >= 12) {
        endGame();
        setGameState(s => ({
            ...s,
            stats: {
                ...s.stats,
                gamesPlayed: s.stats.gamesPlayed + 1,
                gamesWon: s.stats.gamesWon + 1,
                streak: {
                    ...s.stats.streak,
                    gamesWon: (s.stats.streak.gamesWon || 0) + 1
                },
                modesWon: { ...(s.stats.modesWon || {}), streak: ((s.stats.modesWon || {}).streak || 0) + 1 }
            }
        }));
        unlockTierIfQualified('Perfect Streak', { streak });
        return {
            type: 'success',
            message: 'Amazing! You completed the Streak Mode! 🏆',
            completed: true,
            numGuesses: (state.guessHistory || []).length,
            winTime: state.startTime ? Math.round((Date.now() - state.startTime) / 1000) : 0,
            mode: 'streak',
            score: 0
        };
    }

    setGameState(s => ({
        ...s,
        streakMaxRange: (s.streakMaxRange || 100) + 50,
        maxRange: (s.streakMaxRange || 100) + 50,
        maxAttempts: s.maxAttempts - 1,
        attemptsLeft: s.maxAttempts - 1
    }));
    startNextStreakRound();

    const updatedState = getGameState();
    return {
        type: 'success',
        message: `Correct! Streak: <b>${updatedState.streakCurrent}</b> / 12<br>New range: 1-${updatedState.maxRange}<br>Guesses left: ${updatedState.attemptsLeft}`,
        continueStreak: true
    };
}

export function handleStreakLoss() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'game_over', message: 'This game is over. Start a new game to play again.' };
    }
    endGame();
    setGameState(s => ({
        ...s,
        stats: {
            ...s.stats,
            gamesPlayed: s.stats.gamesPlayed + 1,
            streak: {
                ...(s.stats.streak || { current: 0, max: 0, gamesPlayed: 0, gamesWon: 0, bestStreak: 0 }),
                bestStreak: Math.max(((s.stats.streak || {}).bestStreak || 0), s.streakCurrent || 0)
            }
        }
    }));
    return {
        type: 'error',
        message: `Game Over! Your streak: <b>${state.streakCurrent || 0}</b>`,
        numGuesses: (state.guessHistory || []).length,
        mode: 'streak',
        time: state.startTime ? Math.round((Date.now() - state.startTime) / 1000) : 0
    };
}

export function handleHelp() {
    const state = getGameState();
    if (isGameOver(state)) {
        return { type: 'error', message: 'This game is over. Start a new game to play again.' };
    }
    // Multiple hints are allowed; each one narrows the range further.
    // (Help Seeker tiers reward using more hints.)
    const hintsUsed = (state.hintsUsed || 0) + 1;
    const fractions = [0.2, 0.1, 0.05, 0.02];
    const fraction = fractions[Math.min(hintsUsed - 1, fractions.length - 1)];
    const range = state.maxRange - state.minRange;
    const hintRange = Math.max(1, Math.floor(range * fraction));
    const lowerBound = Math.max(state.minRange, getCurrentNumber() - hintRange);
    const upperBound = Math.min(state.maxRange, getCurrentNumber() + hintRange);

    setGameState(s => ({
        ...s,
        usedHelp: true,
        hintsUsed,
        stats: { ...s.stats, hintsUsed: (s.stats.hintsUsed || 0) + 1 }
    }));

    return {
        type: 'hint',
        message: `The number is between ${lowerBound} and ${upperBound}`
    };
}

export function generateNumber() {
    const state = getGameState();
    if (state.gameMode === 'daily') return generateDailyNumber();
    const min = state.minRange;
    const max = state.gameMode === 'streak' ? (state.streakMaxRange || state.maxRange) : state.maxRange;
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Same secret for every player on the same UTC day, any difficulty. */
export function generateDailyNumber(date = new Date()) {
    return dailyNumberForDate(dailyDateString(date));
}

export function isPrime(num) {
    if (num <= 1) return false;
    if (num <= 3) return true;
    if (num % 2 === 0 || num % 3 === 0) return false;
    for (let i = 5; i * i <= num; i += 6) {
        if (num % i === 0 || num % (i + 2) === 0) return false;
    }
    return true;
}

export function getDivisors(num) {
    const divisors = [];
    for (let i = 1; i <= num; i++) {
        if (num % i === 0) divisors.push(i);
    }
    return divisors;
}

export function getMathHint(number) {
    const state = getGameState();
    const hints = [];
    if (isPrime(number)) hints.push('This is a prime number');
    if (number % 2 === 0) hints.push('This number is even');
    if (number % 2 !== 0) hints.push('This number is odd');
    if (number % 3 === 0) hints.push('This number is divisible by 3');
    if (number % 5 === 0) hints.push('This number is divisible by 5');
    if (number % 10 === 0) hints.push('This number is divisible by 10');
    const sqrt = Math.sqrt(number);
    if (Number.isInteger(sqrt)) hints.push(`This is a square number (${sqrt} × ${sqrt})`);
    const sumOfDigits = number.toString().split('').reduce((sum, digit) => sum + parseInt(digit, 10), 0);
    if (sumOfDigits > 10) hints.push(`The sum of its digits is ${sumOfDigits}`);
    return hints.length > 0
        ? hints[Math.floor(Math.random() * hints.length)]
        : `This is a number between ${state.minRange} and ${state.maxRange}`;
}

export function startNewGame() {
    stopAllTimers();
    const prev = getGameState();
    const mode = prev.gameMode;
    const difficulty = prev.difficulty;
    const base = DEFAULT_RANGES[difficulty] || DEFAULT_RANGES.easy;
    let minRange = 1, maxRange = base.max, maxAttempts = base.attempts;

    if (mode === 'daily') {
        minRange = DAILY_MIN; maxRange = DAILY_MAX; maxAttempts = DAILY_ATTEMPTS;
    } else if (mode === 'doublechaos') {
        maxRange = { easy: 200, medium: 400, hard: 600, chaos: 1000 }[difficulty] || 200;
        maxAttempts = { easy: 12, medium: 10, hard: 8, chaos: 6 }[difficulty] || 12;
    } else if (mode === 'streak') {
        maxRange = 100; maxAttempts = 12;
    } else if (mode === 'practice' || mode === 'breakthebot') {
        maxAttempts = Infinity;
    } else if (mode === 'sudden') {
        maxAttempts = 1;
    }

    let timeLeft = null;
    if (mode === 'chaos' || mode === 'doublechaos') timeLeft = CHAOS_INTERVAL_MS / 1000;
    else if (mode === 'blitz') timeLeft = BLITZ_TIME_SEC;

    setGameState(s => ({
        ...s,
        gameOver: false,
        startTime: null,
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
        minRange,
        maxRange,
        maxAttempts,
        attemptsLeft: maxAttempts,
        botMin: minRange,
        botMax: maxRange,
        streakCurrent: mode === 'streak' ? 0 : s.streakCurrent,
        streakMaxRange: mode === 'streak' ? 100 : s.streakMaxRange,
        timeLeft
    }));

    if (mode === 'daily') {
        const existing = getDailyResult();
        if (existing) {
            setGameState(s => ({ ...s, gameOver: true, currentNumber: generateDailyNumber() }));
            if (typeof window !== 'undefined' && window.updateUI) window.updateUI();
            return { type: 'daily_already_played', result: existing };
        }
    }

    const newNumber = generateNumber();
    setGameState(s => ({ ...s, currentNumber: newNumber }));
    resetEasterEggTracking();
    if (typeof window !== 'undefined' && window.updateUI) window.updateUI();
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
            setGameState(s => ({ ...s, currentNumber: newNumber }));
            timeLeft = CHAOS_INTERVAL_MS / 1000;
            const feedbackElem = document.getElementById('feedbackMessage');
            if (feedbackElem) {
                feedbackElem.textContent = 'The secret number has changed!';
                feedbackElem.className = 'hint';
            }
        }
        setGameState(s => ({ ...s, timeLeft }));
        if (window.updateUI) window.updateUI();
    }, 1000);
    setGameState(s => ({
        ...s, chaosStarted: true, chaosCountdownInterval: countdownInterval,
        chaosInterval: null, chaosTimeout: null, timeLeft
    }));
    if (window.updateUI) window.updateUI();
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
        const fullMax = { easy: 200, medium: 400, hard: 600, chaos: 1000 }[currentState.difficulty] || 200;
        let min = Math.floor(Math.random() * (fullMax - 10)) + 1;
        let max = Math.floor(Math.random() * (fullMax - min + 1)) + min;
        if (max - min < 10) max = Math.min(fullMax, min + 10);
        if (max > fullMax) max = fullMax;
        setGameState(s => ({
            ...s,
            minRange: min,
            maxRange: max,
            currentNumber: Math.floor(Math.random() * (max - min + 1)) + min
        }));
        const feedbackElem = document.getElementById('feedbackMessage');
        if (feedbackElem) {
            feedbackElem.textContent = 'The range and number have changed!';
            feedbackElem.className = 'hint';
        }
        if (window.updateUI) window.updateUI();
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
        if (window.updateUI) window.updateUI();
    }, 1000);

    setGameState(s => ({
        ...s, chaosStarted: true, chaosCountdownInterval: countdownInterval,
        chaosInterval: null, chaosTimeout: null, timeLeft
    }));
    if (window.updateUI) window.updateUI();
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
        if (window.updateUI) window.updateUI();
        if (timeLeft <= 0) {
            clearInterval(interval);
            handleBlitzTimeout();
        }
    }, 1000);
    setGameState(s => ({
        ...s, blitzStarted: true, blitzInterval: interval, blitzTimeout: null, timeLeft
    }));
    if (window.updateUI) window.updateUI();
}

export function handleBlitzTimeout() {
    if (isGameOver(getGameState())) return;
    const lossResult = handleLoss();
    const feedbackElem = document.getElementById('feedbackMessage');
    if (feedbackElem) {
        feedbackElem.textContent = "Time's up! You lost.";
        feedbackElem.className = 'error';
    }
    for (const id of ['guessInput', 'submitGuess', 'helpButton']) {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
    }
    import('./ui.js').then(mod => {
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
            scoreDetails: null
        });
        mod.saveToLocalStorage();
    });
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
    const availableNumbers = [];
    for (let i = min; i <= max; i++) {
        if (!guessed.has(i)) availableNumbers.push(i);
    }
    if (availableNumbers.length === 0) return null;

    let intendedGuess;
    const botMin = Math.max(min, state.botMin || min);
    const botMax = Math.min(max, state.botMax || max);
    if (state.difficulty === 'easy') {
        intendedGuess = availableNumbers[Math.floor(Math.random() * availableNumbers.length)];
    } else if (state.difficulty === 'medium' && Math.random() >= 0.7) {
        intendedGuess = availableNumbers[Math.floor(Math.random() * availableNumbers.length)];
    } else if (state.difficulty === 'hard' && Math.random() >= 0.9) {
        intendedGuess = availableNumbers[Math.floor(Math.random() * availableNumbers.length)];
    } else {
        intendedGuess = Math.floor((botMin + botMax) / 2);
    }
    const botGuess = (guessed.has(intendedGuess) || intendedGuess < min || intendedGuess > max)
        ? availableNumbers.reduce(
            (prev, curr) => Math.abs(curr - intendedGuess) < Math.abs(prev - intendedGuess) ? curr : prev,
            availableNumbers[0])
        : intendedGuess;

    const range = max - min;
    const diff = Math.abs(botGuess - number);
    let direction = '';
    if (botGuess < number && botGuess < max) direction = 'higher';
    else if (botGuess > number && botGuess > min) direction = 'lower';
    let guessType = 'neutral';
    let feedback = direction ? `Try ${direction}!` : 'Try again!';
    if (diff <= 5 && botGuess !== number) {
        feedback = direction ? `Hot! Try ${direction}!` : 'Hot!';
        guessType = 'hot';
    } else if (diff >= Math.floor(range * 0.3)) {
        feedback = direction ? `Cold! Try ${direction}!` : 'Cold!';
        guessType = 'cold';
    }
    if (botGuess === number) guessType = 'correct';

    setGameState(s => ({
        ...s,
        botGuessedNumbers: new Set([...guessed, botGuess]),
        botGuessCount: (s.botGuessCount || 0) + 1,
        botGuesses: [...(s.botGuesses || []), { value: botGuess, type: guessType }],
        botMin: ['medium', 'hard', 'chaos'].includes(s.difficulty) && botGuess < number
            ? Math.max(s.botMin || min, botGuess + 1) : s.botMin,
        botMax: ['medium', 'hard', 'chaos'].includes(s.difficulty) && botGuess > number
            ? Math.min(s.botMax || max, botGuess - 1) : s.botMax
    }));

    if (botGuess === number) {
        endGame();
        setGameState(s => ({
            ...s,
            botWon: true,
            stats: { ...s.stats, gamesPlayed: s.stats.gamesPlayed + 1 }
        }));
        const feedbackElem = document.getElementById('feedbackMessage');
        if (feedbackElem) {
            feedbackElem.textContent = 'The bot found the number! You lost.';
            feedbackElem.className = 'error';
        }
        for (const id of ['guessInput', 'submitGuess', 'helpButton']) {
            const el = document.getElementById(id);
            if (el) el.disabled = true;
        }
        import('./ui.js').then(mod => {
            const s = getGameState();
            mod.showEnhancedGameOverScreen({
                score: 0,
                winTime: s.startTime ? Math.round((Date.now() - s.startTime) / 1000) : 0,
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
                scoreDetails: null
            });
            mod.saveToLocalStorage();
        });
        return { type: 'bot_won', guess: botGuess };
    }
    setGameState(s => ({ ...s, botTurn: false }));
    return { type: 'bot_guess', guess: botGuess, feedback, guessType };
}

export const botTakeTurn = breakTheBotTakeTurn;

export function getTodayKey() {
    return `guessRushDaily_${dailyDateString()}`;
}

export function saveDailyResult(result) {
    setItem(getTodayKey(), result);
}

export function getDailyResult() {
    return getItem(getTodayKey()) || null;
}

export function showDailyResultMessage(result) {
    return { type: 'daily_result', result };
}

/** Daily stats are updated only for daily-mode games, once per UTC day. */
export function updateDailyStats(win) {
    const state = getGameState();
    if (state.gameMode !== 'daily') return;
    const today = dailyDateString();
    const stats = state.stats.dailyStats || {
        daysPlayed: 0, daysWon: 0, currentStreak: 0, maxStreak: 0,
        lastWinDate: null, lastPlayedDate: null
    };
    if (stats.lastPlayedDate === today) return;

    const yesterday = dailyDateString(new Date(Date.now() - 86400000));
    const currentStreak = win
        ? (stats.lastWinDate === yesterday ? (stats.currentStreak || 0) + 1 : 1)
        : 0;
    setGameState(s => ({
        ...s,
        stats: {
            ...s.stats,
            dailyStats: {
                ...stats,
                daysPlayed: (stats.daysPlayed || 0) + 1,
                daysWon: (stats.daysWon || 0) + (win ? 1 : 0),
                currentStreak,
                maxStreak: Math.max(stats.maxStreak || 0, currentStreak),
                lastWinDate: win ? today : stats.lastWinDate,
                lastPlayedDate: today
            }
        }
    }));
}

export function getTodayDateStr() {
    return dailyDateString();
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
        startTime: null,
        usedHelp: false,
        hintsUsed: 0,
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
