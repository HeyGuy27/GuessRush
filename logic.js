// Pure, browser-safe game logic. No DOM, storage, or Node imports here,
// so this module can be unit-tested with node:test and used in the browser.

export const TIER_ORDER = ['bronze', 'silver', 'gold', 'platinum'];

export const DAILY_MIN = 1;
export const DAILY_MAX = 100;
export const DAILY_ATTEMPTS = 12;

/**
 * Deep-clone a value, preserving Set/Map, Infinity/-Infinity and NaN.
 * Game state only holds plain data plus numeric timer ids (or null),
 * so structuredClone is safe where available; the manual fallback
 * covers older browsers.
 */
export function deepClone(value) {
    if (typeof structuredClone === 'function') {
        try {
            return structuredClone(value);
        } catch {
            // fall through to the manual clone
        }
    }
    return manualClone(value);
}

function manualClone(value) {
    if (value === null || typeof value !== 'object') return value;
    if (value instanceof Set) return new Set([...value].map(manualClone));
    if (value instanceof Map) {
        return new Map([...value].map(([k, v]) => [manualClone(k), manualClone(v)]));
    }
    if (value instanceof Date) return new Date(value.getTime());
    if (Array.isArray(value)) return value.map(manualClone);
    const out = {};
    for (const [key, val] of Object.entries(value)) out[key] = manualClone(val);
    return out;
}

const SPECIAL_KEY = '__guessRushType';

/**
 * Encode a value into JSON-safe data, preserving Set/Map and
 * Infinity/-Infinity/NaN (which plain JSON.stringify destroys).
 */
export function serializeValue(value) {
    if (value === Infinity) return { [SPECIAL_KEY]: 'Infinity' };
    if (value === -Infinity) return { [SPECIAL_KEY]: '-Infinity' };
    if (typeof value === 'number' && Number.isNaN(value)) return { [SPECIAL_KEY]: 'NaN' };
    if (value instanceof Set) {
        return { [SPECIAL_KEY]: 'Set', values: [...value].map(serializeValue) };
    }
    if (value instanceof Map) {
        return {
            [SPECIAL_KEY]: 'Map',
            entries: [...value].map(([k, v]) => [serializeValue(k), serializeValue(v)])
        };
    }
    if (Array.isArray(value)) return value.map(serializeValue);
    if (value !== null && typeof value === 'object') {
        const out = {};
        for (const [key, val] of Object.entries(value)) out[key] = serializeValue(val);
        return out;
    }
    return value;
}

/** Inverse of serializeValue. Plain legacy JSON passes through unchanged. */
export function deserializeValue(value) {
    if (Array.isArray(value)) return value.map(deserializeValue);
    if (value !== null && typeof value === 'object') {
        switch (value[SPECIAL_KEY]) {
            case 'Infinity': return Infinity;
            case '-Infinity': return -Infinity;
            case 'NaN': return NaN;
            case 'Set': return new Set((value.values || []).map(deserializeValue));
            case 'Map':
                return new Map((value.entries || []).map(
                    ([k, v]) => [deserializeValue(k), deserializeValue(v)]
                ));
            default: {
                const out = {};
                for (const [key, val] of Object.entries(value)) out[key] = deserializeValue(val);
                return out;
            }
        }
    }
    return value;
}

/** Escape a string for safe interpolation into innerHTML. */
export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Strictly parse a guess. Only whole decimal integers are accepted:
 * "12abc", "1e3", "3.5", "" and "  " are all rejected.
 * @returns {{ok:true, value:number}|{ok:false, reason:string}}
 */
export function parseGuessInput(raw, minRange, maxRange) {
    if (raw === null || raw === undefined) return { ok: false, reason: 'empty' };
    const text = String(raw).trim();
    if (text === '') return { ok: false, reason: 'empty' };
    if (!/^-?\d+$/.test(text)) return { ok: false, reason: 'not-an-integer' };
    const value = Number(text);
    if (!Number.isSafeInteger(value)) return { ok: false, reason: 'not-an-integer' };
    if (typeof minRange === 'number' && typeof maxRange === 'number' &&
        (value < minRange || value > maxRange)) {
        return { ok: false, reason: 'out-of-range', value };
    }
    return { ok: true, value };
}

/** True when no further guesses may be processed for this game. */
export function isGameOver(state) {
    return Boolean(state && state.gameOver);
}

export function calculateScore({ numGuesses, winTime, usedHelp, difficulty }) {
    let score = 1000;
    score -= 50 * (numGuesses - 1);
    score -= 2 * winTime;
    if (usedHelp) score -= 100;
    let multiplier = 1;
    if (difficulty === 'medium') multiplier = 1.2;
    else if (difficulty === 'hard') multiplier = 1.4;
    else if (difficulty === 'chaos') multiplier = 1.6;
    score = Math.round(score * multiplier);
    return Math.max(0, score);
}

export function isPerfectGame(numGuesses, winTime, usedHelp) {
    return numGuesses === 1 && !usedHelp && winTime < 5;
}

/** UTC date string (YYYY-MM-DD) used as the daily seed / storage key. */
export function dailyDateString(date = new Date()) {
    return date.toISOString().slice(0, 10);
}

/**
 * The daily secret: deterministic from the UTC date string only.
 * Fixed range 1-100 for every player, independent of difficulty,
 * so everyone playing on the same UTC day gets the same number.
 */
export function dailyNumberForDate(dateStr) {
    const seed = `GuessRush-daily-${dateStr}`;
    let hash = 0x811c9dc5; // FNV-1a offset basis
    for (let i = 0; i < seed.length; i++) {
        hash ^= seed.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    const span = DAILY_MAX - DAILY_MIN + 1;
    return DAILY_MIN + ((hash >>> 0) % span);
}

export function getDailyNumber(date = new Date()) {
    return dailyNumberForDate(dailyDateString(date));
}

export const achievementDescriptions = {
    'First Win': 'Win your first game',
    'Lightning Fast': 'Win quickly with few guesses',
    'Streak Master': 'Win multiple streak rounds in a row',
    'Bot Buster (Easy)': 'Beat the bot on easy difficulty',
    'Bot Buster (Medium)': 'Beat the bot on medium difficulty',
    'Bot Buster (Hard)': 'Beat the bot on hard difficulty',
    'Bot Buster (Chaos)': 'Beat the bot on chaos difficulty',
    'Math Whiz': 'Win in math mode',
    'Daily Champion': 'Win daily challenges',
    'Chaos Master': 'Win in chaos mode',
    'Perfect Score': 'Win with a high score',
    'Help Seeker': 'Win after using hints — more hints, higher tier',
    'Persistent': 'Win after using most of your attempts',
    'Lucky Guess': 'Win on your first try',
    'Speed Demon': 'Win very quickly',
    'Range Master': 'Win with a large number range',
    'Blitz Champion': 'Win in blitz mode',
    'Sudden Death': 'Win in sudden death mode',
    'Reverse Master': 'Win in reverse mode',
    'Double Chaos': 'Win in double chaos mode',
    'Break the Bot': 'Win in break the bot mode',
    'Comeback King': 'Win after a run of cold guesses',
    'All Rounder': 'Win in many different modes',
    'Never Give Up': 'Win using your last attempt',
    'Perfect Streak': 'Complete streak mode without a loss',
    'Game Master': 'Unlock every other achievement',
    'Into the Storm': 'Win Double Chaos on easy difficulty',
    'Chaos Handler': 'Win Double Chaos on medium difficulty',
    'Master of Mayhem': 'Win Double Chaos on hard difficulty',
    'Lord of the Double Chaos': 'Win Double Chaos on chaos difficulty',
    'Total Wins': 'Win games to unlock higher tiers',
    'Perfect Game': 'Win in 1 guess, no hints, under 5 seconds',
};

// Every condition receives the same context object:
// { mode, difficulty, numGuesses, maxAttempts, usedHelp, hintsUsed, score,
//   winTime, range (range size), streak, gamesWon, perfectGames,
//   daysWon, dailyStreak, mathWins, coldStreak, modesWonCount,
//   allOtherAchievementsEarned }
// Tiers are listed bronze -> platinum and evaluation awards the
// highest tier whose condition holds.
export const tieredAchievements = {
    'Lightning Fast': [
        { tier: 'bronze', condition: (c) => c.numGuesses < 6, description: 'Win in less than 6 guesses' },
        { tier: 'silver', condition: (c) => c.numGuesses < 4, description: 'Win in less than 4 guesses' },
        { tier: 'gold', condition: (c) => c.numGuesses === 1, description: 'Win on your first guess!' }
    ],
    'Bot Buster (Easy)': [
        { tier: 'bronze', condition: (c) => c.difficulty === 'easy', description: 'Beat the bot on Easy difficulty' }
    ],
    'Bot Buster (Medium)': [
        { tier: 'silver', condition: (c) => c.difficulty === 'medium', description: 'Beat the bot on Medium difficulty' }
    ],
    'Bot Buster (Hard)': [
        { tier: 'gold', condition: (c) => c.difficulty === 'hard', description: 'Beat the bot on Hard difficulty' }
    ],
    'Bot Buster (Chaos)': [
        { tier: 'platinum', condition: (c) => c.difficulty === 'chaos', description: 'Beat the bot on Chaos difficulty!' }
    ],
    'Streak Master': [
        { tier: 'bronze', condition: (c) => c.streak >= 1, description: 'Win 1 streak round in a row' },
        { tier: 'silver', condition: (c) => c.streak >= 4, description: 'Win 4 streak rounds in a row' },
        { tier: 'gold', condition: (c) => c.streak >= 8, description: 'Win 8 streak rounds in a row' },
        { tier: 'platinum', condition: (c) => c.streak >= 12, description: 'Win 12 streak rounds in a row!' }
    ],
    'Persistent': [
        { tier: 'bronze', condition: (c) => Number.isFinite(c.maxAttempts) && c.numGuesses >= Math.floor(0.8 * c.maxAttempts), description: 'Win after using 80%+ of attempts' },
        { tier: 'silver', condition: (c) => Number.isFinite(c.maxAttempts) && c.numGuesses >= Math.floor(0.9 * c.maxAttempts), description: 'Win after using 90%+ of attempts' },
        { tier: 'gold', condition: (c) => c.numGuesses === c.maxAttempts, description: 'Win on your last attempt' },
        { tier: 'platinum', condition: (c) => c.numGuesses === c.maxAttempts && !c.usedHelp, description: 'Win on last attempt without hints' }
    ],
    'Help Seeker': [
        { tier: 'bronze', condition: (c) => c.hintsUsed >= 1, description: 'Win after using at least 1 hint' },
        { tier: 'silver', condition: (c) => c.hintsUsed >= 2, description: 'Win after using at least 2 hints' },
        { tier: 'gold', condition: (c) => c.hintsUsed >= 3, description: 'Win after using at least 3 hints' },
        { tier: 'platinum', condition: (c) => c.hintsUsed >= 4, description: 'Win after using at least 4 hints' }
    ],
    'Perfect Score': [
        { tier: 'bronze', condition: (c) => c.score >= 800, description: 'Win with a score of at least 800' },
        { tier: 'silver', condition: (c) => c.score >= 1000, description: 'Win with a score of at least 1000' },
        { tier: 'gold', condition: (c) => c.score >= 1200, description: 'Win with a score of at least 1200' },
        { tier: 'platinum', condition: (c) => c.numGuesses === 1 && !c.usedHelp && (c.difficulty === 'hard' || c.difficulty === 'chaos'), description: 'First guess, no hints, on hard or chaos difficulty' }
    ],
    'Range Master': [
        { tier: 'bronze', condition: (c) => c.range >= 100, description: 'Win with a range of at least 1-100' },
        { tier: 'silver', condition: (c) => c.range >= 250, description: 'Win with a range of at least 1-250' },
        { tier: 'gold', condition: (c) => c.range >= 500, description: 'Win with a range of at least 1-500' },
        { tier: 'platinum', condition: (c) => c.range >= 1000, description: 'Win with a range of at least 1-1000' }
    ],
    'Daily Champion': [
        { tier: 'bronze', condition: (c) => c.daysWon >= 1, description: 'Win 1 daily challenge' },
        { tier: 'silver', condition: (c) => c.daysWon >= 5, description: 'Win 5 daily challenges' },
        { tier: 'gold', condition: (c) => c.daysWon >= 15, description: 'Win 15 daily challenges' },
        { tier: 'platinum', condition: (c) => c.dailyStreak >= 30, description: 'Win 30 daily challenges in a row' }
    ],
    'Blitz Champion': [
        { tier: 'bronze', condition: (c) => c.mode === 'blitz' && c.winTime <= 30, description: 'Win blitz mode' },
        { tier: 'silver', condition: (c) => c.mode === 'blitz' && c.winTime < 20, description: 'Win blitz mode in under 20 seconds' },
        { tier: 'gold', condition: (c) => c.mode === 'blitz' && c.winTime < 10, description: 'Win blitz mode in under 10 seconds' },
        { tier: 'platinum', condition: (c) => c.mode === 'blitz' && c.numGuesses === 1 && c.winTime <= 30, description: 'Win blitz mode with only one guess' }
    ],
    'Math Whiz': [
        { tier: 'bronze', condition: (c) => c.mode === 'math', description: 'Win math mode' },
        { tier: 'silver', condition: (c) => c.mode === 'math' && !c.usedHelp, description: 'Win math mode with no hints' },
        { tier: 'gold', condition: (c) => c.mode === 'math' && c.numGuesses === 1, description: 'Win math mode on first try' },
        { tier: 'platinum', condition: (c) => c.mathWins >= 10, description: 'Win math mode 10 times' }
    ],
    'Comeback King': [
        { tier: 'bronze', condition: (c) => c.coldStreak >= 3, description: 'Win after 3 cold guesses in a row' },
        { tier: 'silver', condition: (c) => c.coldStreak >= 5, description: 'Win after 5 cold guesses in a row' },
        { tier: 'gold', condition: (c) => c.coldStreak >= 7, description: 'Win after 7 cold guesses in a row' },
        { tier: 'platinum', condition: (c) => c.coldStreak >= 10, description: 'Win after 10 cold guesses in a row' }
    ],
    'All Rounder': [
        { tier: 'bronze', condition: (c) => c.modesWonCount >= 3, description: 'Win in 3 different modes' },
        { tier: 'silver', condition: (c) => c.modesWonCount >= 6, description: 'Win in 6 different modes' },
        { tier: 'gold', condition: (c) => c.modesWonCount >= 9, description: 'Win in 9 different modes' },
        { tier: 'platinum', condition: (c) => c.modesWonCount >= 9 && !c.usedHelp, description: 'Win in 9 different modes, latest win without hints' }
    ],
    'Never Give Up': [
        { tier: 'bronze', condition: (c) => c.numGuesses === c.maxAttempts, description: 'Win using your last attempt' }
    ],
    'Perfect Streak': [
        { tier: 'bronze', condition: (c) => c.streak >= 12, description: 'Complete Streak Mode without a loss' }
    ],
    'Chaos Master': [
        { tier: 'bronze', condition: (c) => c.mode === 'chaos', description: 'Win in chaos mode' }
    ],
    'Break the Bot': [
        { tier: 'bronze', condition: (c) => c.mode === 'breakthebot', description: 'Win in break the bot mode' }
    ],
    'Double Chaos': [
        { tier: 'bronze', condition: (c) => c.mode === 'doublechaos', description: 'Win in double chaos mode' }
    ],
    'Reverse Master': [
        { tier: 'bronze', condition: (c) => c.mode === 'reverse', description: 'Win in reverse mode' }
    ],
    'Sudden Death': [
        { tier: 'bronze', condition: (c) => c.mode === 'sudden', description: 'Win in sudden death mode' }
    ],
    'Lucky Guess': [
        { tier: 'bronze', condition: (c) => c.numGuesses === 1, description: 'Win on your first guess' }
    ],
    'Speed Demon': [
        { tier: 'bronze', condition: (c) => c.winTime < 30, description: 'Win in under 30 seconds' },
        { tier: 'silver', condition: (c) => c.winTime < 20, description: 'Win in under 20 seconds' },
        { tier: 'gold', condition: (c) => c.winTime < 10, description: 'Win in under 10 seconds' },
        { tier: 'platinum', condition: (c) => c.winTime < 5, description: 'Win in under 5 seconds' }
    ],
    'First Win': [
        { tier: 'bronze', condition: (c) => c.gamesWon >= 1, description: 'Win your first game' }
    ],
    'Total Wins': [
        { tier: 'bronze', condition: (c) => c.gamesWon >= 1, description: 'First Win - Win 1 game' },
        { tier: 'silver', condition: (c) => c.gamesWon >= 10, description: 'Getting Started - Win 10 games' },
        { tier: 'gold', condition: (c) => c.gamesWon >= 25, description: 'Seasoned Winner - Win 25 games' },
        { tier: 'platinum', condition: (c) => c.gamesWon >= 50, description: 'Victory Veteran - Win 50 games' }
    ],
    'Into the Storm': [
        { tier: 'bronze', condition: (c) => c.mode === 'doublechaos' && c.difficulty === 'easy', description: 'Win Double Chaos on easy' }
    ],
    'Chaos Handler': [
        { tier: 'silver', condition: (c) => c.mode === 'doublechaos' && c.difficulty === 'medium', description: 'Win Double Chaos on medium' }
    ],
    'Master of Mayhem': [
        { tier: 'gold', condition: (c) => c.mode === 'doublechaos' && c.difficulty === 'hard', description: 'Win Double Chaos on hard' }
    ],
    'Lord of the Double Chaos': [
        { tier: 'platinum', condition: (c) => c.mode === 'doublechaos' && c.difficulty === 'chaos', description: 'Win Double Chaos on chaos' }
    ],
    'Perfect Game': [
        { tier: 'bronze', condition: (c) => c.perfectGames >= 1, description: 'Achieve 1 perfect game' },
        { tier: 'silver', condition: (c) => c.perfectGames >= 3, description: 'Achieve 3 perfect games' },
        { tier: 'gold', condition: (c) => c.perfectGames >= 5, description: 'Achieve 5 perfect games' },
        { tier: 'platinum', condition: (c) => c.perfectGames >= 10, description: 'Achieve 10 perfect games!' }
    ],
    'Game Master': [
        { tier: 'platinum', condition: (c) => c.allOtherAchievementsEarned === true, description: 'Unlock every other achievement' }
    ],
};

/**
 * Highest tier of `name` whose condition holds for the context,
 * regardless of the order tiers are listed in. Null if none.
 */
export function evaluateAchievementTier(name, context = {}) {
    const tiers = tieredAchievements[name];
    if (!tiers) return null;
    let best = null;
    let bestRank = -1;
    for (const { tier, condition } of tiers) {
        let holds = false;
        try {
            holds = Boolean(condition(context));
        } catch {
            holds = false;
        }
        const rank = TIER_ORDER.indexOf(tier);
        if (holds && rank > bestRank) {
            best = tier;
            bestRank = rank;
        }
    }
    return best;
}

/** Game Master requires every other achievement to be earned. */
export function isGameMasterEarned(earned) {
    const set = earned instanceof Set ? earned : new Set(earned || []);
    return Object.keys(achievementDescriptions)
        .filter((name) => name !== 'Game Master')
        .every((name) => set.has(name));
}
