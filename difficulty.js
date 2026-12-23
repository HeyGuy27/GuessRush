import { getGameState, setGameState } from './state.js';
import { getModeSettings } from './config.js';

/**
 * Apply range/attempt settings for the current mode + difficulty.
 * Uses the same getModeSettings() as startNewGame() (#87) — there is
 * no second copy of the mode table. Switching mode keeps the chosen
 * difficulty (#34); this never touches state.difficulty.
 */
export function updateDifficultySettings() {
    const state = getGameState();
    const settings = getModeSettings(state.gameMode, state.difficulty);
    setGameState(s => ({
        ...s,
        minRange: settings.minRange,
        maxRange: settings.maxRange,
        maxAttempts: settings.maxAttempts,
        attemptsLeft: settings.maxAttempts,
        ...(state.gameMode === 'streak'
            ? { streakCurrent: 0, streakMaxRange: settings.maxRange }
            : {})
    }));
    return settings;
}
