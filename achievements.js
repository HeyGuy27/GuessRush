import { tierNames } from './config.js';
import { setGameState, _internalGameState } from './state.js';
import {
    achievementDescriptions, tieredAchievements, isGameMasterEarned,
    findNextAchievement, getNearAchievementTracker, getAchievementProgress
} from './logic.js';

export { achievementDescriptions, tieredAchievements,
    findNextAchievement, getNearAchievementTracker, getAchievementProgress };

function ensureAchievementContainers(gameState) {
    if (!(gameState.achievements instanceof Set)) {
        gameState.achievements = new Set(
            Array.isArray(gameState.achievements) ? gameState.achievements : []);
    }
    if (!gameState.achievementsTiers || typeof gameState.achievementsTiers !== 'object') {
        gameState.achievementsTiers = {};
    }
}

/**
 * Unlock an achievement tier. Only the highest tier is kept, the unlock
 * is mirrored into the internal state (callers may pass a clone), and
 * Game Master is checked after every unlock.
 * @returns {boolean} true if a new tier was unlocked
 */
export function unlockAchievement(gameState, name, tier = null) {
    if (!name || !tier) return false;
    ensureAchievementContainers(gameState);
    const internal = _internalGameState();
    ensureAchievementContainers(internal);

    const currentTiers = [
        ...(Array.isArray(gameState.achievementsTiers[name]) ? gameState.achievementsTiers[name] : []),
        ...(Array.isArray(internal.achievementsTiers[name]) ? internal.achievementsTiers[name] : [])
    ];
    const highest = currentTiers.reduce(
        (max, t) => Math.max(max, tierNames.indexOf(t)), -1);
    if (tierNames.indexOf(tier) <= highest) return false;

    gameState.achievementsTiers[name] = [tier];
    gameState.achievements.add(name);
    internal.achievementsTiers[name] = [tier];
    internal.achievements.add(name);

    setGameState(state => {
        const already = state.achievementsEarnedThisRound.some(
            a => a.name === name && a.tier === tier);
        return already ? {} : {
            achievementsEarnedThisRound: [
                ...state.achievementsEarnedThisRound.filter(a => a.name !== name),
                { name, tier }
            ]
        };
    });
    // UI is loaded lazily (#90): no static achievements<->ui cycle, so
    // the logic layer imports cleanly in Node/tests. In the browser
    // ui.js is already loaded and this resolves immediately.
    if (typeof document !== 'undefined') {
        import('./ui.js').then(mod => {
            mod.showAchievementNotification(name, tier);
            mod.updateAchievementsDisplay();
            mod.saveToLocalStorage();
        }).catch(() => {});
    }

    if (name !== 'Game Master') checkSecretAchievement(internal);
    return true;
}

export function getAchievementDescription(name, tier) {
    if (tieredAchievements[name]) {
        const tierData = tieredAchievements[name].find(t => t.tier === tier);
        if (tierData) return tierData.description;
    }
    return achievementDescriptions[name] || 'Achievement unlocked!';
}

/**
 * Game Master (secret): requires every other achievement.
 * Called from unlockAchievement after each unlock.
 */
export function checkSecretAchievement(gameState) {
    ensureAchievementContainers(gameState);
    if (!gameState.achievements.has('Game Master') &&
        isGameMasterEarned(gameState.achievements)) {
        return unlockAchievement(gameState, 'Game Master', 'platinum');
    }
    return false;
}
