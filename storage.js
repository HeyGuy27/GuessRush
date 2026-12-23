import { serializeValue, deserializeValue } from './logic.js';
import { EASTER_EGGS } from './config.js';

// Storage only (#90): no DOM/window UI calls from here. Callers decide
// how to surface a false/null result.

const PLAIN_KEYS = new Set(['guessRushTheme', 'guessRushPlayerName', 'guessRushWelcomeCompleted']);

export function getItem(key) {
    try {
        if (PLAIN_KEYS.has(key)) {
            const value = localStorage.getItem(key);
            return key === 'guessRushWelcomeCompleted' ? value === 'true' : value;
        }
        const raw = localStorage.getItem(key);
        return raw === null ? null : deserializeValue(JSON.parse(raw));
    } catch (e) {
        console.warn('Storage get error:', e);
        return null;
    }
}

export function setItem(key, value) {
    try {
        if (PLAIN_KEYS.has(key)) {
            localStorage.setItem(key, String(value));
        } else {
            // serializeValue preserves Set/Infinity, which plain JSON destroys.
            localStorage.setItem(key, JSON.stringify(serializeValue(value)));
        }
        return true;
    } catch (e) {
        console.warn('Storage set error:', e);
        return false;
    }
}

export function removeItem(key) {
    try {
        localStorage.removeItem(key);
        return true;
    } catch (e) {
        console.warn('Storage remove error:', e);
        return false;
    }
}

// ---------------------------------------------------------------------
// Daily in-progress persistence (#5/#12): guesses/attempts/hints for a
// daily game are saved under the UTC day it STARTED, separately from
// the completed result, so a refresh restores them and a game that
// crosses midnight still belongs to its start day.
export function dailyResultKey(dateStr) { return `guessRushDaily_${dateStr}`; }
export function dailyProgressKey(dateStr) { return `guessRushDailyProgress_${dateStr}`; }
export function saveDailyProgress(dateStr, progress) {
    if (!dateStr) return false;
    return setItem(dailyProgressKey(dateStr), { ...progress, date: dateStr, inProgress: true });
}
export function getDailyProgress(dateStr) {
    const progress = dateStr ? getItem(dailyProgressKey(dateStr)) : null;
    return progress && progress.inProgress ? progress : null;
}
export function clearDailyProgress(dateStr) {
    if (dateStr) removeItem(dailyProgressKey(dateStr));
}

/**
 * Save a discovered Easter Egg ID.
 * @returns {boolean} true if this is a new discovery
 */
export function saveDiscovery(eggId) {
    try {
        let discoveries = getItem('guessRush_discoveries') || [];
        if (!Array.isArray(discoveries)) discoveries = [];
        const alreadyDiscovered = discoveries.some(d =>
            typeof d === 'string' ? d === eggId : d.id === eggId);
        if (alreadyDiscovered) return false;
        discoveries.push({ id: eggId, discoveredAt: new Date().toISOString() });
        setItem('guessRush_discoveries', discoveries);
        checkMetaAchievements(discoveries.length);
        return true;
    } catch (e) {
        console.warn('Storage saveDiscovery error:', e);
        return false;
    }
}

export function getDiscoveries() {
    try {
        const discoveries = getItem('guessRush_discoveries');
        return Array.isArray(discoveries) ? discoveries : [];
    } catch (e) {
        console.warn('Storage getDiscoveries error:', e);
        return [];
    }
}

/** Meta-achievements at 1 and at all Easter Eggs discovered (#88 list). */
function checkMetaAchievements(discoveryCount) {
    try {
        let milestones = getItem('guessRush_milestones') || {};
        if (typeof milestones !== 'object' || Array.isArray(milestones)) milestones = {};
        const notify = (title, message, grand = false) => {
            if (typeof window !== 'undefined' && window.showMetaAchievement) {
                window.showMetaAchievement(title, message, grand);
            }
        };
        if (discoveryCount === 1 && !milestones.rabbitHole) {
            milestones.rabbitHole = true;
            setItem('guessRush_milestones', milestones);
            notify('The Rabbit Hole', "You've taken the first step into the unknown.");
        }
        if (discoveryCount === EASTER_EGGS.length && !milestones.architectOfSecrets) {
            milestones.architectOfSecrets = true;
            setItem('guessRush_milestones', milestones);
            notify('The Architect of Secrets',
                'You have uncovered every hidden truth. You are the master of the game.', true);
        }
    } catch (e) {
        console.warn('Meta-achievement check error:', e);
    }
}
