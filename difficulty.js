import { getGameState, setGameState } from './state.js';
import { DEFAULT_RANGES } from './config.js';
import { DAILY_MIN, DAILY_MAX, DAILY_ATTEMPTS } from './logic.js';

/**
 * Apply range/attempt settings for the current mode + difficulty.
 * startNewGame() in gameLogic.js computes the same settings itself;
 * this stays for the mode/difficulty change handlers.
 */
export function updateDifficultySettings() {
    const state = getGameState();
    const range = DEFAULT_RANGES[state.difficulty] || DEFAULT_RANGES.easy;

    if (state.gameMode === 'daily') {
        // Daily is identical for every player: difficulty is ignored.
        setGameState(s => ({
            ...s, minRange: DAILY_MIN, maxRange: DAILY_MAX,
            maxAttempts: DAILY_ATTEMPTS, attemptsLeft: DAILY_ATTEMPTS
        }));
        return;
    }
    if (state.gameMode === 'doublechaos') {
        const maxRange = { easy: 200, medium: 400, hard: 600, chaos: 1000 }[state.difficulty] || 200;
        const maxAttempts = { easy: 12, medium: 10, hard: 8, chaos: 6 }[state.difficulty] || 12;
        setGameState(s => ({ ...s, minRange: 1, maxRange, maxAttempts, attemptsLeft: maxAttempts }));
        return;
    }
    if (state.gameMode === 'streak') {
        setGameState(s => ({
            ...s, minRange: 1, maxRange: 100, maxAttempts: 12, attemptsLeft: 12,
            streakCurrent: 0, streakMaxRange: 100
        }));
        return;
    }
    if (state.gameMode === 'practice' || state.gameMode === 'breakthebot') {
        setGameState(s => ({
            ...s, minRange: range.min, maxRange: range.max,
            maxAttempts: Infinity, attemptsLeft: Infinity
        }));
        return;
    }
    if (state.gameMode === 'sudden') {
        setGameState(s => ({
            ...s, minRange: range.min, maxRange: range.max,
            maxAttempts: 1, attemptsLeft: 1
        }));
        return;
    }
    setGameState(s => ({
        ...s, minRange: range.min, maxRange: range.max,
        maxAttempts: range.attempts, attemptsLeft: range.attempts
    }));
}
