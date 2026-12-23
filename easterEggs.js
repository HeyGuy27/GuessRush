import { setGameState, _internalGameState } from './state.js';
import { saveDiscovery } from './storage.js';
import { EASTER_EGGS, EASTER_EGG_BY_ID } from './config.js';
import { createDefaultEasterEggs } from './logic.js';

export { EASTER_EGGS };

/**
 * Evaluate easter egg conditions based on player behavior.
 * Returns ONE message for the caller to show as a single toast (#14):
 * no parallel 'newDiscovery' event/notification is fired here.
 * Only first-time discoveries return a message.
 */
export function evaluateEasterEggs(currentGuess, targetNumber, isWin, attemptNumber, usedHelp) {
    const state = _internalGameState();
    const eggs = { ...createDefaultEasterEggs(), ...(state.easterEggs || {}) };
    const span = Math.max(1, state.maxRange - state.minRange + 1);
    const distance = Math.abs(currentGuess - targetNumber);
    const now = Date.now();

    eggs.guessTimestamps = [...eggs.guessTimestamps, now].slice(-10);
    eggs.lastThreeGuessesDistances = [...eggs.lastThreeGuessesDistances, distance].slice(-3);

    const potential = [];
    const add = (id) => potential.push(EASTER_EGG_BY_ID[id]);

    // First-guess-win streak (#15): increment first, then judge, so
    // Calculated fires on the 2nd consecutive first-guess win.
    if (isWin && attemptNumber === 1) {
        eggs.consecutiveFirstGuessWins = (eggs.consecutiveFirstGuessWins || 0) + 1;
        if (state.stats.gamesPlayed === 0 && eggs.consecutiveFirstGuessWins === 1) {
            add('beginners_luck');
        } else if (eggs.consecutiveFirstGuessWins >= 2) {
            eggs.consecutiveFirstGuessWins = 0;
            add('calculated');
        } else {
            add('witchcraft');
        }
    } else if ((isWin && attemptNumber > 1) || (!isWin && attemptNumber === 1)) {
        eggs.consecutiveFirstGuessWins = 0;
    }

    if (isWin) {
        eggs.recentWinGuesses = [...eggs.recentWinGuesses, attemptNumber].slice(-3);
        if (eggs.recentWinGuesses.length >= 3 &&
            eggs.recentWinGuesses.every(g => g < 3)) {
            eggs.recentWinGuesses = [];
            add('stop_showing_off');
        }
        if (!usedHelp) {
            eggs.gamesPlayedWithoutHints++;
            if (eggs.gamesPlayedWithoutHints >= 5) {
                eggs.gamesPlayedWithoutHints = 0;
                add('no_hints_master');
            }
        } else {
            eggs.gamesPlayedWithoutHints = 0;
        }
    }

    if (!usedHelp && distance > 0.3 * span) {
        eggs.consecutiveFarGuessesWithoutHints = (eggs.consecutiveFarGuessesWithoutHints || 0) + 1;
        if (eggs.consecutiveFarGuessesWithoutHints >= 10) {
            eggs.consecutiveFarGuessesWithoutHints = 0;
            add('just_vibes');
        }
    } else {
        eggs.consecutiveFarGuessesWithoutHints = 0;
    }

    if (eggs.guessTimestamps.length >= 10 &&
        eggs.guessTimestamps.at(-1) - eggs.guessTimestamps[0] < 5000) {
        eggs.guessTimestamps = [];
        add('spray_pray');
    }

    if (currentGuess === state.minRange || currentGuess === state.maxRange) {
        eggs.consecutiveBoundaryGuesses =
            eggs.lastBoundaryGuess === currentGuess ? eggs.consecutiveBoundaryGuesses + 1 : 1;
        eggs.lastBoundaryGuess = currentGuess;
        if (eggs.consecutiveBoundaryGuesses >= 3) {
            eggs.consecutiveBoundaryGuesses = 0;
            add('qa_engineer');
        }
    } else {
        eggs.consecutiveBoundaryGuesses = 0;
        eggs.lastBoundaryGuess = null;
    }

    if (eggs.lastThreeGuessesDistances.length >= 3) {
        const [first, second, third] = eggs.lastThreeGuessesDistances;
        if (first < 0.1 * span && second > 0.4 * span && third < 0.1 * span) {
            add('emotional_hotcold');
        }
        if (eggs.lastThreeGuessesDistances.every(d => d > 0.5 * span)) {
            add('colder_ex');
        }
    }

    if (currentGuess === attemptNumber && !eggs.hasTriggeredMetaGuess) {
        eggs.hasTriggeredMetaGuess = true;
        add('meta_guess');
    }

    let message = null;
    if (potential.length > 0) {
        const selected = potential.reduce((best, egg) =>
            egg.priority > best.priority ? egg : best);
        if (eggs.lastTriggeredEgg !== selected.message) {
            eggs.lastTriggeredEgg = selected.message;
            // Single notification (#14): the returned message is the
            // only toast; discovery is recorded silently here.
            if (saveDiscovery(selected.id)) message = selected.message;
        }
    }

    setGameState(s => ({ ...s, easterEggs: eggs }));
    return message;
}

/** Reset per-game tracking; cross-game counters survive. */
export function resetEasterEggTracking() {
    setGameState(state => ({
        ...state,
        easterEggs: {
            ...createDefaultEasterEggs(),
            ...(state.easterEggs || {}),
            lastThreeGuessesDistances: [],
            consecutiveBoundaryGuesses: 0,
            lastBoundaryGuess: null,
            consecutiveFarGuessesWithoutHints: 0,
            hasTriggeredMetaGuess: false,
            lastTriggeredEgg: null
            // Kept: guessTimestamps, consecutiveFirstGuessWins,
            // gamesPlayedWithoutHints, recentWinGuesses
        }
    }));
}
