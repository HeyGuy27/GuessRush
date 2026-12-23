// Pure, browser-safe game logic. No DOM or storage here (config.js is
// pure data), so this module can be unit-tested with node:test.
import {
    DAILY_MIN, DAILY_MAX, DAILY_ATTEMPTS, MODE_IDS, DIFFICULTY_IDS,
    PERSONAL_BEST_MODE_IDS, MODES, MATH_HINT_INFO,
    HINT_FRACTIONS, SUDDEN_HINT_FRACTION, MAX_HINTS,
    binarySearchAttempts, attemptsForRange, streakRoundSettings
} from './config.js';

export { DAILY_MIN, DAILY_MAX, DAILY_ATTEMPTS, binarySearchAttempts, attemptsForRange, streakRoundSettings };
export const TIER_ORDER = ['bronze', 'silver', 'gold', 'platinum'];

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



// Relative heat tiers: distance as a share of the range span, so
// "hot" means the same thing in 1-100 and 1-1000.
export const HEAT_TIERS = [
    { key: 'burning', label: 'Burning', emoji: '🔥', share: '🟥', maxShare: 0.02 },
    { key: 'hot', label: 'Hot', emoji: '♨️', share: '🟧', maxShare: 0.05 },
    { key: 'warm', label: 'Warm', emoji: '🌡️', share: '🟨', maxShare: 0.12 },
    { key: 'cool', label: 'Cool', emoji: '💨', share: '🟦', maxShare: 0.25 },
    { key: 'cold', label: 'Cold', emoji: '🧊', share: '🟪', maxShare: 0.45 },
    { key: 'freezing', label: 'Freezing', emoji: '❄️', share: '⬜', maxShare: Infinity },
];
export function heatTierForDistance(distance, minRange, maxRange) {
    const span = Math.max(1, maxRange - minRange + 1);
    const share = Math.abs(distance) / span;
    return HEAT_TIERS.find(t => share <= t.maxShare) || HEAT_TIERS.at(-1);
}
/**
 * Full guess feedback: relative heat tier + higher/lower direction.
 * Reverse mode inverts only the heat tier; direction stays truthful.
 */
export function getGuessFeedback({ guess, secret, minRange, maxRange, reverse = false }) {
    if (guess === secret) {
        return { correct: true, heat: 'correct', label: 'Correct', emoji: '🎯',
            share: '🟩', direction: null, guessType: 'correct',
            message: '🎯 Correct!' };
    }
    const distance = Math.abs(guess - secret);
    let tier = heatTierForDistance(distance, minRange, maxRange);
    if (reverse) {
        const idx = HEAT_TIERS.indexOf(tier);
        tier = HEAT_TIERS[HEAT_TIERS.length - 1 - idx];
    }
    const direction = guess < secret ? 'higher' : 'lower';
    const arrow = direction === 'higher' ? '⬆️' : '⬇️';
    return {
        correct: false, heat: tier.key, label: tier.label, emoji: tier.emoji,
        share: tier.share, direction, distance,
        guessType: tier.key,
        hot: tier.key === 'burning' || tier.key === 'hot',
        cold: tier.key === 'cold' || tier.key === 'freezing',
        reverse: Boolean(reverse),
        heatMeaning: reverse
            ? 'Reverse mode: heat is inverted — Freezing means close, Burning means far. Higher/lower is truthful.'
            : 'Burning means close, Freezing means far.',
        message: reverse
            ? `${tier.emoji} ${tier.label} (🔄 reversed heat)! Try ${direction} ${arrow}`
            : `${tier.emoji} ${tier.label}! Try ${direction} ${arrow}`
    };
}
/**
 * Wordle-style daily share text: emoji progress per guess, no secret
 * number and no guess values. trail = heat keys in guess order
 * ('correct' for the winning guess).
 */
export function buildDailyShareText({ date, win, attempts, maxAttempts = DAILY_ATTEMPTS, trail = [], streak = 0, url = '' }) {
    const emojiByHeat = Object.fromEntries(HEAT_TIERS.map(t => [t.key, t.share]));
    emojiByHeat.correct = '🟩';
    const line = (trail || []).map(h => emojiByHeat[h] || '⬜').join('');
    const score = win ? `${attempts}/${maxAttempts}` : `X/${maxAttempts}`;
    let text = `GuessRush Daily ${date} — ${score}`;
    if (line) text += `\n${line}`;
    if (streak > 1) text += `\n🔥 ${streak}-day streak`;
    if (url) text += `\n${url}`;
    return text;
}
/** Migrate the renamed achievement in saved tiers/set data. */
export function migrateAchievementName(name) {
    return name === 'Lightning Fast' ? 'Sharp Shooter' : name;
}
export function migrateAchievementTiers(tiers = {}) {
    const out = {};
    for (const [name, value] of Object.entries(tiers || {})) {
        const key = migrateAchievementName(name);
        const tier = Array.isArray(value) ? value[0] : value;
        if (!tier) continue;
        // Merged/renamed duplicates keep the highest tier ever earned;
        // de-duplicated achievements (#36) keep their existing tier.
        const existing = out[key] && out[key][0];
        if (!existing || TIER_ORDER.indexOf(tier) > TIER_ORDER.indexOf(existing)) {
            out[key] = [tier];
        }
    }
    return out;
}
export function migrateAchievementNames(names = []) {
    return [...new Set((names || []).map(migrateAchievementName))];
}

export const achievementDescriptions = {
    'First Win': 'Win your first game',
    'Sharp Shooter': 'Win with few guesses',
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
    'Lucky Guess': 'Win on your first try (hints allowed)',
    'Speed Demon': 'Win very quickly',
    'Range Master': 'Win with a large number range',
    'Blitz Champion': 'Win in blitz mode',
    'Sudden Death': 'Win in sudden death mode',
    'Reverse Master': 'Win in reverse mode',
    'Double Chaos': 'Win in double chaos mode',
    'Break the Bot': 'Win in break the bot mode',
    'Comeback King': 'Win after a run of cold/freezing guesses',
    'All Rounder': 'Win in many different modes',
    'Never Give Up': 'Win on your last attempt after cold/freezing guesses',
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
    'Sharp Shooter': [
        { tier: 'bronze', condition: (c) => c.numGuesses < 6, description: 'Win in less than 6 guesses' },
        { tier: 'silver', condition: (c) => c.numGuesses < 4, description: 'Win in less than 4 guesses' },
        { tier: 'gold', condition: (c) => c.numGuesses <= 2, description: 'Win in 2 guesses or fewer' },
        { tier: 'platinum', condition: (c) => c.numGuesses === 1 && !c.usedHelp, description: 'Win on your first guess, no hints' }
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
        { tier: 'bronze', condition: (c) => Number.isFinite(c.maxAttempts) && c.numGuesses >= 0.8 * c.maxAttempts, description: 'Win after using 80%+ of attempts' },
        { tier: 'silver', condition: (c) => Number.isFinite(c.maxAttempts) && c.numGuesses >= 0.9 * c.maxAttempts, description: 'Win after using 90%+ of attempts' },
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
        { tier: 'bronze', condition: (c) => c.coldStreak >= 3, description: 'Win after 3 cold/freezing guesses in a row' },
        { tier: 'silver', condition: (c) => c.coldStreak >= 5, description: 'Win after 5 cold/freezing guesses in a row' },
        { tier: 'gold', condition: (c) => c.coldStreak >= 7, description: 'Win after 7 cold/freezing guesses in a row' },
        { tier: 'platinum', condition: (c) => c.coldStreak >= 10, description: 'Win after 10 cold/freezing guesses in a row' }
    ],
    'All Rounder': [
        { tier: 'bronze', condition: (c) => c.modesWonCount >= 3, description: 'Win in 3 different modes' },
        { tier: 'silver', condition: (c) => c.modesWonCount >= 6, description: 'Win in 6 different modes' },
        { tier: 'gold', condition: (c) => c.modesWonCount >= 9, description: 'Win in 9 different modes' },
        { tier: 'platinum', condition: (c) => c.modesWonCount >= 9 && !c.usedHelp, description: 'Win in 9 different modes, latest win without hints' }
    ],
    'Never Give Up': [
        // Distinct from Persistent (last attempt): a last-attempt win
        // after a run of cold/freezing guesses.
        { tier: 'bronze', condition: (c) => c.numGuesses === c.maxAttempts && (c.coldStreak || 0) >= 2, description: 'Win on your last attempt after 2+ cold/freezing guesses in a row' }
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
        { tier: 'bronze', condition: (c) => c.gamesWon >= 5, description: 'Getting Warm - Win 5 games' },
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

/**
 * Build the main achievements panel list: every achievement ever earned
 * (from achievementsTiers, which persists across rounds), with the ones
 * unlocked in the current round flagged isNew and sorted first. The
 * panel must never claim "none earned" while tiers exist just because a
 * new round cleared achievementsEarnedThisRound.
 */
export function buildAchievementsPanelList(achievementsTiers = {}, earnedThisRound = []) {
    const newNames = new Set(
        (Array.isArray(earnedThisRound) ? earnedThisRound : []).map(a => a && a.name)
    );
    const list = [];
    for (const [name, tiers] of Object.entries(achievementsTiers || {})) {
        const tier = Array.isArray(tiers) ? tiers[0] : null;
        if (!tier || !TIER_ORDER.includes(tier)) continue;
        list.push({ name, tier, isNew: newNames.has(name) });
    }
    // Achievements unlocked this round are in tiers already; include any
    // that are not yet mirrored there so a fresh unlock always shows.
    for (const a of (Array.isArray(earnedThisRound) ? earnedThisRound : [])) {
        if (a && a.name && a.tier && !list.some(item => item.name === a.name)) {
            list.push({ name: a.name, tier: a.tier, isNew: true });
        }
    }
    return list.sort((a, b) =>
        Number(b.isNew) - Number(a.isNew) ||
        TIER_ORDER.indexOf(b.tier) - TIER_ORDER.indexOf(a.tier) ||
        a.name.localeCompare(b.name));
}


// ---------------------------------------------------------------------
// Personal best comparison (#2): compare against the best BEFORE this
// game updated it. A first game in a mode is a New Personal Best,
// never a tie with itself.
export function comparePersonalBest(previousBest, score) {
    const prev = (previousBest === null || previousBest === undefined ||
        previousBest === Infinity || Number.isNaN(previousBest)) ? null : previousBest;
    if (prev === null) {
        return { status: 'new', isNewPersonalBest: true, isFirst: true,
            previousBest: null, score, delta: score, label: 'New Personal Best!' };
    }
    if (score > prev) {
        return { status: 'new', isNewPersonalBest: true, isFirst: false,
            previousBest: prev, score, delta: score - prev, label: 'New Personal Best!' };
    }
    if (score === prev) {
        return { status: 'tied', isNewPersonalBest: false, isFirst: false,
            previousBest: prev, score, delta: 0, label: 'Tied Personal Best!' };
    }
    return { status: 'below', isNewPersonalBest: false, isFirst: false,
        previousBest: prev, score, delta: score - prev, label: `Best: ${prev}` };
}

/** Elapsed whole seconds, minimum 1 so a first-guess win is never 0s (#29). */
export function elapsedSeconds(startTime, now = Date.now()) {
    if (!startTime) return 1;
    return Math.max(1, Math.round((now - startTime) / 1000));
}

/**
 * Hint range (#7/#8/#30): a window of `fraction` of the span that
 * always contains the secret but is placed at a random offset, so the
 * secret is not the center (except when clamping at a range edge
 * leaves no choice). Width shrinks per hint; Sudden Death's window
 * covers half the span. `random` is injectable for tests.
 */
export function hintRangeFor({ secret, minRange, maxRange, hintNumber = 1, mode = null, random = Math.random }) {
    const span = Math.max(1, maxRange - minRange + 1);
    const fraction = mode === 'sudden'
        ? SUDDEN_HINT_FRACTION
        : HINT_FRACTIONS[Math.min(Math.max(1, hintNumber) - 1, HINT_FRACTIONS.length - 1)];
    const width = Math.min(span, Math.max(2, Math.round(span * fraction)));
    // Offset of the secret inside the window: 0..width-1, avoiding the
    // exact center when the window is wide enough to allow it.
    let offset = Math.floor(random() * width);
    const center = Math.floor((width - 1) / 2);
    if (width > 3 && offset === center) offset = (offset + 1) % width;
    let lowerBound = secret - offset;
    let upperBound = lowerBound + width - 1;
    if (lowerBound < minRange) { upperBound += minRange - lowerBound; lowerBound = minRange; }
    if (upperBound > maxRange) { lowerBound -= upperBound - maxRange; upperBound = maxRange; }
    lowerBound = Math.max(minRange, lowerBound);
    upperBound = Math.min(maxRange, upperBound);
    return { lowerBound, upperBound, width: upperBound - lowerBound + 1, fraction,
        centered: (lowerBound + upperBound) / 2 === secret };
}
export { MAX_HINTS };

/** Mark guesses made before a Chaos secret change as stale (#28). */
export function markGuessesStale(history = []) {
    return (history || []).map(h => ({ ...h, stale: true }));
}

// ---------------------------------------------------------------------
// Daily streak display (#13): a streak only counts if the last daily
// win was today or yesterday (UTC); a missed day resets it to 0.
export function dailyStreakDisplay(dailyStats = {}, today = dailyDateString()) {
    const stats = dailyStats || {};
    if (!stats.currentStreak || !stats.lastWinDate) return 0;
    const yesterday = dailyDateString(new Date(Date.parse(`${today}T00:00:00Z`) - 86400000));
    return (stats.lastWinDate === today || stats.lastWinDate === yesterday)
        ? stats.currentStreak : 0;
}
export function normalizeDailyStats(dailyStats = {}, today = dailyDateString()) {
    const stats = { daysPlayed: 0, daysWon: 0, currentStreak: 0, maxStreak: 0,
        lastWinDate: null, lastPlayedDate: null, ...(dailyStats || {}) };
    return { ...stats, currentStreak: dailyStreakDisplay(stats, today) };
}

// ---------------------------------------------------------------------
// Math hints (#3/#4/#32): every applicable hint for the secret, each
// with a stable id; getNextMathHint never repeats one within a game
// and every number in any range has several hints.
export function isPrimeNumber(num) {
    if (num <= 1) return false;
    if (num <= 3) return true;
    if (num % 2 === 0 || num % 3 === 0) return false;
    for (let i = 5; i * i <= num; i += 6) {
        if (num % i === 0 || num % (i + 2) === 0) return false;
    }
    return true;
}
export function mathHintsForNumber(number, { minRange = 1, maxRange = 100 } = {}) {
    const hints = [];
    const digits = String(Math.abs(number)).split('').map(Number);
    hints.push(number % 2 === 0
        ? { id: 'even', text: 'This number is even' }
        : { id: 'odd', text: 'This number is odd' });
    if (isPrimeNumber(number)) hints.push({ id: 'prime', text: 'This is a prime number' });
    else if (number > 1) hints.push({ id: 'composite', text: 'This is not a prime number' });
    for (const d of [3, 5, 7, 10]) {
        if (number % d === 0) hints.push({ id: `div${d}`, text: `This number is divisible by ${d}` });
    }
    const sqrt = Math.sqrt(number);
    if (Number.isInteger(sqrt)) hints.push({ id: 'square', text: `This is a square number (${sqrt} × ${sqrt})` });
    const cbrt = Math.round(Math.cbrt(number));
    if (cbrt > 1 && cbrt ** 3 === number) hints.push({ id: 'cube', text: `This is a cube number (${cbrt} × ${cbrt} × ${cbrt})` });
    hints.push({ id: 'digit-sum', text: `The sum of its digits is ${digits.reduce((a, b) => a + b, 0)}` });
    hints.push({ id: 'digit-count', text: `This number has ${digits.length} digit${digits.length === 1 ? '' : 's'}` });
    hints.push({ id: 'last-digit', text: `Its last digit is ${digits[digits.length - 1]}` });
    if (digits.length > 1) hints.push({ id: 'first-digit', text: `Its first digit is ${digits[0]}` });
    const span = Math.max(1, maxRange - minRange + 1);
    const bucket = Math.min(3, Math.floor(((number - minRange) / span) * 4));
    hints.push({ id: 'quarter', text: `It is in the ${['lowest', 'second', 'third', 'highest'][bucket]} quarter of the range` });
    return hints;
}
/** Next unused math hint, or null when all have been shown. */
export function getNextMathHint(number, usedIds = [], range = {}) {
    const used = new Set(usedIds || []);
    const available = mathHintsForNumber(number, range).filter(h => !used.has(h.id));
    if (available.length === 0) return null;
    // Deterministic per-number rotation so different secrets surface
    // different hints first, without ever repeating within a game.
    const start = Math.abs(number * 7 + used.size * 3) % available.length;
    return available[start];
}
/** Data for the math-hints info box (#3/#4): visibility + minimize state. */
export function getMathHintsInfo(state = {}) {
    return {
        visible: state.gameMode === 'math',
        minimized: Boolean(state.mathHintsMinimized),
        hints: MATH_HINT_INFO,
        shownHintIds: state.mathHintsShown || [],
        currentHint: state.currentMathHint || null
    };
}

// ---------------------------------------------------------------------
// Bot (#33): binary-search based at every difficulty, with noise that
// shrinks as difficulty rises. Easy is fallible but no longer random;
// Chaos is near-optimal. Bounds always narrow from bot feedback.
export const BOT_NOISE = { easy: 0.35, medium: 0.2, hard: 0.08, chaos: 0.02 };
export function chooseBotGuess({ minRange, maxRange, botMin, botMax, guessed = new Set(),
    difficulty = 'easy', random = Math.random }) {
    const lo = Math.max(minRange, botMin ?? minRange);
    const hi = Math.min(maxRange, botMax ?? maxRange);
    const span = Math.max(0, hi - lo);
    const noise = BOT_NOISE[difficulty] ?? BOT_NOISE.easy;
    const midpoint = (lo + hi) / 2;
    const jitter = (random() * 2 - 1) * noise * span;
    let guess = Math.round(Math.min(hi, Math.max(lo, midpoint + jitter)));
    if (guessed.has(guess)) {
        // Nearest unguessed number inside the known bounds.
        for (let d = 1; d <= span + 1; d++) {
            if (guess + d <= hi && !guessed.has(guess + d)) { guess += d; break; }
            if (guess - d >= lo && !guessed.has(guess - d)) { guess -= d; break; }
        }
    }
    return guess;
}
export function updateBotBounds({ botMin, botMax, minRange, maxRange, botGuess, secret }) {
    return {
        botMin: botGuess < secret ? Math.max(botMin ?? minRange, botGuess + 1) : (botMin ?? minRange),
        botMax: botGuess > secret ? Math.min(botMax ?? maxRange, botGuess - 1) : (botMax ?? maxRange)
    };
}

// ---------------------------------------------------------------------
// Victory labels (#37): "Lightning fast" is reserved for genuinely
// fast wins (<=10s), not every win under 30s.
export function getVictoryFeedback({ numGuesses = 0, winTime = 0 } = {}) {
    let message;
    if (numGuesses === 1) message = '🎯 Perfect! First try!';
    else if (numGuesses <= 3) message = `🚀 Excellent! Solved in ${numGuesses} guesses!`;
    else if (numGuesses <= 5) message = `👍 Great job! Solved in ${numGuesses} guesses!`;
    else if (numGuesses <= 8) message = `✅ Well done! Solved in ${numGuesses} guesses!`;
    else message = `🎉 Victory! Solved in ${numGuesses} guesses!`;
    let speedLabel = null;
    if (winTime > 0 && winTime <= 10) speedLabel = '⚡ Lightning fast!';
    else if (winTime <= 30) speedLabel = '⏱️ Quick thinking!';
    return { message, speedLabel, lightning: speedLabel === '⚡ Lightning fast!',
        fullMessage: speedLabel ? `${message} ${speedLabel}` : message };
}

// ---------------------------------------------------------------------
// Default stats / easter-egg tracking (#85): the one factory used by
// state.js, statsManager reset, and anywhere else that resets stats.
function emptyModeStats() {
    return { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalWinTime: 0, totalAttempts: 0, totalScore: 0 };
}
export function createDefaultStats() {
    return {
        gamesPlayed: 0,
        gamesWon: 0,
        bestScore: Infinity,
        totalAttempts: 0,
        hintsUsed: 0,
        avgWinTime: 0,
        // Best Scores data covers all 11 modes (#21).
        bestByMode: Object.fromEntries(MODE_IDS.map(id => [id, Infinity])),
        modesWon: {},
        modesPlayed: {},
        favoriteMode: null,
        dailyStats: { daysPlayed: 0, daysWon: 0, currentStreak: 0, maxStreak: 0,
            lastWinDate: null, lastPlayedDate: null },
        totalScore: 0,
        perfectGames: 0,
        streak: { current: 0, max: 0, gamesPlayed: 0, gamesWon: 0, bestStreak: 0,
            runsPlayed: 0, runsWon: 0 },
        // Personal Bests cards: scored modes only, no bot/practice (#20).
        personalBests: Object.fromEntries(PERSONAL_BEST_MODE_IDS.map(id =>
            [id, { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 }])),
        advancedStats: Object.fromEntries(MODE_IDS.map(id =>
            [id, Object.fromEntries(DIFFICULTY_IDS.map(d => [d, emptyModeStats()]))])),
        ranking: {
            currentLevel: 1,
            currentTitle: 'Novice',
            totalExperience: 0,
            levelThresholds: [0, 100, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000],
            titles: ['Novice', 'Apprentice', 'Explorer', 'Strategist', 'Mastermind',
                'Virtuoso', 'Legend', 'Mythic', 'Divine', 'Transcendent']
        }
    };
}
export function createDefaultEasterEggs() {
    return {
        guessTimestamps: [],
        consecutiveFirstGuessWins: 0,
        gamesPlayedWithoutHints: 0,
        lastThreeGuessesDistances: [],
        consecutiveBoundaryGuesses: 0,
        lastBoundaryGuess: null,
        recentWinGuesses: [],
        consecutiveFarGuessesWithoutHints: 0,
        lastTriggeredEgg: null,
        hasTriggeredMetaGuess: false
    };
}

/** Favorite mode by games PLAYED, not won (#23). Legacy saves fall
 *  back to summing advancedStats; Practice/bot never win the title. */
export function getFavoriteMode(stats = {}) {
    const played = { ...(stats.modesPlayed || {}) };
    if (Object.keys(played).length === 0 && stats.advancedStats) {
        for (const [mode, byDiff] of Object.entries(stats.advancedStats)) {
            played[mode] = Object.values(byDiff || {})
                .reduce((sum, d) => sum + (d?.gamesPlayed || 0), 0);
        }
    }
    let best = null;
    for (const mode of MODE_IDS) {
        if (mode === 'practice') continue;
        const count = played[mode] || 0;
        if (count > 0 && (!best || count > best.gamesPlayed)) {
            best = { mode, label: MODES[mode].label, gamesPlayed: count };
        }
    }
    return best;
}

/** Best Scores for all 11 modes (#21), 0 when never won. */
export function getBestScoresByMode(stats = {}) {
    return MODE_IDS.map(mode => {
        const raw = (stats.bestByMode || {})[mode];
        return { mode, label: MODES[mode].label, icon: MODES[mode].icon,
            bestScore: (raw === null || raw === undefined || raw === Infinity) ? 0 : raw };
    });
}

// ---------------------------------------------------------------------
// Next / near achievements by proximity (#9/#10): countable
// achievements report current/target/remaining; ranking is by the
// fraction remaining, so 9/10 wins beats "win Chaos once" (0/1).
const ACHIEVEMENT_PROGRESS = {
    'First Win': { targets: [1], value: s => s.stats?.gamesWon || 0, unit: 'wins' },
    'Total Wins': { targets: [5, 10, 25, 50], value: s => s.stats?.gamesWon || 0, unit: 'wins' },
    'Perfect Game': { targets: [1, 3, 5, 10], value: s => s.stats?.perfectGames || 0, unit: 'perfect games' },
    'Streak Master': { targets: [1, 4, 8, 12],
        value: s => Math.max(s.streakCurrent || 0, s.stats?.streak?.bestStreak || 0), unit: 'streak rounds' },
    'Perfect Streak': { targets: [12],
        value: s => Math.max(s.streakCurrent || 0, s.stats?.streak?.bestStreak || 0), unit: 'streak rounds' },
    'Daily Champion': { targets: [1, 5, 15, 30],
        value: (s, tier) => tier === 'platinum'
            ? dailyStreakDisplay(s.stats?.dailyStats)
            : (s.stats?.dailyStats?.daysWon || 0), unit: 'daily wins' },
    'All Rounder': { targets: [3, 6, 9, 9],
        value: s => Object.keys(s.stats?.modesWon || {}).length, unit: 'modes won' },
    'Math Whiz': { targets: [1, 1, 1, 10],
        value: s => (s.stats?.modesWon || {}).math || 0, unit: 'math wins' },
    'Perfect Score': { targets: [800, 1000, 1200, null],
        value: s => (s.stats?.bestScore === Infinity ? 0 : (s.stats?.bestScore || 0)), unit: 'best score' }
};
const MODE_WIN_ACHIEVEMENTS = {
    'Chaos Master': 'chaos', 'Break the Bot': 'breakthebot', 'Double Chaos': 'doublechaos',
    'Reverse Master': 'reverse', 'Sudden Death': 'sudden'
};

export function getAchievementProgress(state = {}) {
    const tiersHeld = state.achievementsTiers || {};
    const out = [];
    for (const [name, tiers] of Object.entries(tieredAchievements)) {
        const held = Array.isArray(tiersHeld[name]) ? tiersHeld[name][0] : null;
        const heldIndex = held ? TIER_ORDER.indexOf(held) : -1;
        for (const tierData of tiers) {
            const tierIndex = TIER_ORDER.indexOf(tierData.tier);
            if (tierIndex <= heldIndex) continue;
            const spec = ACHIEVEMENT_PROGRESS[name];
            let current = null, target = null, remaining = null, remainingRatio = 1;
            if (spec) {
                target = spec.targets[tierIndex] ?? null;
                current = spec.value(state, tierData.tier);
                if (target !== null) {
                    remaining = Math.max(0, target - current);
                    remainingRatio = target > 0 ? remaining / target : 1;
                }
            } else if (MODE_WIN_ACHIEVEMENTS[name]) {
                current = (state.stats?.modesWon || {})[MODE_WIN_ACHIEVEMENTS[name]] || 0;
                target = 1;
                remaining = Math.max(0, 1 - current);
                remainingRatio = remaining;
            }
            out.push({ name, tier: tierData.tier, description: tierData.description,
                current, target, remaining, remainingRatio,
                progress: target ? Math.min(1, (current || 0) / target) : null,
                unit: spec?.unit || null });
            break; // only the next unearned tier of each achievement
        }
    }
    return out.sort((a, b) =>
        a.remainingRatio - b.remainingRatio ||
        (a.remaining ?? Infinity) - (b.remaining ?? Infinity) ||
        a.name.localeCompare(b.name));
}

/** The single closest unearned achievement (#9), or null if all earned. */
export function findNextAchievement(state = {}) {
    return getAchievementProgress(state)[0] || null;
}

/** Achievements within `within` of unlocking, for the tracker (#10). */
export function getNearAchievements(state = {}, within = 2) {
    return getAchievementProgress(state)
        .filter(a => a.remaining !== null && a.remaining > 0 && a.remaining <= within &&
            a.target > 1);
}
export function getNearAchievementTracker(state = {}) {
    const near = getNearAchievements(state, 2);
    if (near.length === 0) return null;
    const top = near[0];
    return { ...top, near,
        message: `Only ${top.remaining} more ${top.unit || ''} to unlock ${top.name} (${top.tier})!`.replace('  ', ' ') };
}

/** Deterministic secret from a challenge seed (#74): same seed+range, same number. */
export function seededNumber(seed, minRange, maxRange) {
    const str = `GuessRush-challenge-${seed}-${minRange}-${maxRange}`;
    let hash = 0x811c9dc5;
    for (let i=0;i<str.length;i++){hash^=str.charCodeAt(i);hash=Math.imul(hash,0x01000193);}
    return minRange + ((hash>>>0) % (maxRange-minRange+1));
}
