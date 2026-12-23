// Single source of truth for modes, difficulties, ranges, attempts,
// hints and Easter Eggs (#86/#88/#89). Pure data + pure helpers only:
// no DOM, storage or imports, so logic.js can build on it and tests
// can import it directly.

export const tierColors = { bronze: '#cd7f32', silver: '#b0b0b0', gold: '#ffd700', platinum: '#00e6e6' };
export const tierIcons = { bronze: '🥉', silver: '🥈', gold: '🥇', platinum: '🏆' };
export const tierNames = ['bronze', 'silver', 'gold', 'platinum'];

export const CHAOS_INTERVAL_MS = 15000;
export const BLITZ_TIME_SEC = 30;
export const DAILY_MIN = 1;
export const DAILY_MAX = 100;
export const DAILY_ATTEMPTS = 8;
export const STREAK_ROUNDS = 12;

// Hints (#7/#8/#30): the first hint is free, every further hint costs
// 1 attempt, at most MAX_HINTS per game, and each hint's range is a
// shrinking share of the span placed at a random offset around the
// secret (never centered on it). Sudden Death gets a much wider first
// range so a hint is helpful, not near-certain.
export const MAX_HINTS = 4;
export const HINT_FRACTIONS = [0.2, 0.1, 0.05, 0.02];
export const SUDDEN_HINT_FRACTION = 0.5;
export const HINT_FREE_COUNT = 1;
export const HINT_ATTEMPT_COST = 1;

/** Attempts needed to guarantee a win by binary search in a range. */
export function binarySearchAttempts(rangeSize) {
    return Math.max(1, Math.ceil(Math.log2(Math.max(1, rangeSize) + 1)));
}
export function attemptsForRange(rangeSize, slack = 0) {
    return binarySearchAttempts(rangeSize) + slack;
}
/**
 * Streak rounds 1-12 (#26): range grows by 50 (1-100 .. 1-650), slack
 * over the binary-search minimum shrinks 3 -> 2 -> 1, so every round
 * stays winnable (round 12: 1-650 needs 10, gets 11).
 */
export function streakRoundSettings(round) {
    const r = Math.min(STREAK_ROUNDS, Math.max(1, round));
    const maxRange = 100 + (r - 1) * 50;
    const slack = r <= 4 ? 3 : r <= 8 ? 2 : 1;
    return { round: r, minRange: 1, maxRange, maxAttempts: attemptsForRange(maxRange, slack) };
}

// Attempts scale with range size (binary search needs 7/8/9/10);
// slack shrinks as difficulty rises: +3 / +2 / +1 / +0.
export const DIFFICULTIES = {
    easy:   { id: 'easy',   label: 'Easy',   min: 1, max: 100,  attempts: 10, doubleChaosMax: 200,  doubleChaosAttempts: 11 },
    medium: { id: 'medium', label: 'Medium', min: 1, max: 250,  attempts: 10, doubleChaosMax: 400,  doubleChaosAttempts: 10 },
    hard:   { id: 'hard',   label: 'Hard',   min: 1, max: 500,  attempts: 10, doubleChaosMax: 600,  doubleChaosAttempts: 10 },
    chaos:  { id: 'chaos',  label: 'Chaos',  min: 1, max: 1000, attempts: 10, doubleChaosMax: 1000, doubleChaosAttempts: 10 }
};
export const DIFFICULTY_IDS = Object.keys(DIFFICULTIES);
export const DEFAULT_RANGES = Object.fromEntries(
    DIFFICULTY_IDS.map(id => [id, { min: DIFFICULTIES[id].min, max: DIFFICULTIES[id].max, attempts: DIFFICULTIES[id].attempts }]));
export const DOUBLE_CHAOS_RANGES = Object.fromEntries(
    DIFFICULTY_IDS.map(id => [id, { max: DIFFICULTIES[id].doubleChaosMax, attempts: DIFFICULTIES[id].doubleChaosAttempts }]));

/**
 * Mode definition objects (#89). `scored` modes earn score/stats/XP;
 * `personalBest` modes get a Personal Bests card (all scored modes —
 * the legacy 'bot' alias and Practice never do, #20).
 */
export const MODES = {
    classic:      { id: 'classic', label: 'Classic', icon: '🎯', scored: true, personalBest: true,
        explanation: 'Guess the hidden number within the range and limited attempts.' },
    chaos:        { id: 'chaos', label: 'Chaos', icon: '🌪️', scored: true, personalBest: true, timed: 'chaos',
        explanation: 'The secret number changes every 15 seconds (countdown shown). The timer starts after your first valid guess — you lose only when your attempts run out.' },
    math:         { id: 'math', label: 'Math', icon: '➗', scored: true, personalBest: true,
        explanation: 'Get math hints to help you guess the number.' },
    daily:        { id: 'daily', label: 'Daily', icon: '📅', scored: true, personalBest: true, fixedDifficulty: true,
        explanation: 'Daily challenge: the same secret number (1-100, 8 attempts) for every player, seeded by the UTC date. Difficulty does not affect it. One scored game per UTC day.' },
    streak:       { id: 'streak', label: 'Streak', icon: '🔥', scored: true, personalBest: true, fixedDifficulty: true,
        explanation: 'Win? The range increases and attempts decrease! How long can your streak last?' },
    reverse:      { id: 'reverse', label: 'Reverse', icon: '🔄', scored: true, personalBest: true,
        explanation: 'Heat feedback is reversed (Burning = far, Freezing = close). Higher/lower stays truthful.' },
    blitz:        { id: 'blitz', label: 'Blitz', icon: '⚡', scored: true, personalBest: true, timed: 'blitz',
        explanation: 'You have only 30 seconds to guess the number! The countdown starts after your first valid guess.' },
    sudden:       { id: 'sudden', label: 'Sudden Death', icon: '💀', scored: true, personalBest: true,
        explanation: 'Only one guess! Hit or miss.' },
    doublechaos:  { id: 'doublechaos', label: 'Double Chaos', icon: '🌀', scored: true, personalBest: true, timed: 'chaos',
        explanation: 'Range and number change every 15 seconds (countdown shown, starts after your first valid guess). You lose only when your attempts run out.' },
    breakthebot:  { id: 'breakthebot', label: 'Break the Bot', icon: '🧠', scored: true, personalBest: true, unlimitedAttempts: true,
        explanation: 'Try to outsmart the bot! Take turns guessing. If the bot finds the number first, you lose.' },
    practice:     { id: 'practice', label: 'Practice', icon: '🏋️', scored: false, personalBest: false, unlimitedAttempts: true,
        explanation: 'Unlimited attempts, no timer. Achievements and score are not earned in practice.' }
};
export const MODE_IDS = Object.keys(MODES);
export const SCORED_MODE_IDS = MODE_IDS.filter(id => MODES[id].scored);
export const PERSONAL_BEST_MODE_IDS = MODE_IDS.filter(id => MODES[id].personalBest);
export const modeExplanations = Object.fromEntries(MODE_IDS.map(id => [id, MODES[id].explanation]));
export const difficultyExplanations = Object.fromEntries(DIFFICULTY_IDS.map(id =>
    [id, `Guess a number between ${DIFFICULTIES[id].min}-${DIFFICULTIES[id].max}. ${DIFFICULTIES[id].attempts} attempts.`]));

/**
 * Range/attempts/time for a mode + difficulty — the one place this is
 * computed (#86/#87); startNewGame and the difficulty handlers both
 * use it. Mode switches keep the chosen difficulty (#34): difficulty
 * is an input here, never reset by a mode change.
 */
export function getModeSettings(mode, difficulty = 'easy', streakRound = 1) {
    const diff = DIFFICULTIES[difficulty] || DIFFICULTIES.easy;
    let settings = { minRange: diff.min, maxRange: diff.max, maxAttempts: diff.attempts, timeLeft: null };
    if (mode === 'daily') {
        settings = { minRange: DAILY_MIN, maxRange: DAILY_MAX, maxAttempts: DAILY_ATTEMPTS, timeLeft: null };
    } else if (mode === 'doublechaos') {
        settings = { minRange: 1, maxRange: diff.doubleChaosMax, maxAttempts: diff.doubleChaosAttempts, timeLeft: CHAOS_INTERVAL_MS / 1000 };
    } else if (mode === 'streak') {
        const round = streakRoundSettings(streakRound);
        settings = { minRange: round.minRange, maxRange: round.maxRange, maxAttempts: round.maxAttempts, timeLeft: null };
    } else if (MODES[mode]?.unlimitedAttempts) {
        settings.maxAttempts = Infinity;
    } else if (mode === 'sudden') {
        settings.maxAttempts = 1;
    }
    if (mode === 'chaos') settings.timeLeft = CHAOS_INTERVAL_MS / 1000;
    if (mode === 'blitz') settings.timeLeft = BLITZ_TIME_SEC;
    return settings;
}

export function getDifficultyExplanation(difficulty, gameMode) {
    if (gameMode === 'daily') {
        return `Daily is fixed for everyone: guess a number between ${DAILY_MIN}-${DAILY_MAX}. ${DAILY_ATTEMPTS} attempts. Difficulty is ignored.`;
    }
    if (gameMode === 'streak') {
        return `${STREAK_ROUNDS} rounds: each win grows the range by 50 (1-100 up to 1-650) and your spare attempts shrink. Can you survive all ${STREAK_ROUNDS}?`;
    }
    const s = getModeSettings(gameMode, difficulty);
    let text = `Guess a number between ${s.minRange}-${s.maxRange}.`;
    if (difficulty === 'chaos' && gameMode === 'chaos') text += ' The number may change!';
    if (gameMode === 'breakthebot') return `${text} Unlimited attempts — take turns with the bot.`;
    if (gameMode === 'practice') return `${text} Unlimited attempts.`;
    if (gameMode === 'sudden') return `${text} 1 attempt only.`;
    return `${text} ${s.maxAttempts} attempts.`;
}

/** Math-mode hint reference shown in the info box (#3/#4 data). */
export const MATH_HINT_INFO = [
    { title: 'Even', text: 'The number is divisible by 2 (e.g., 2, 4, 6).' },
    { title: 'Odd', text: 'The number is not divisible by 2 (e.g., 1, 3, 5).' },
    { title: 'Prime', text: 'The number is only divisible by 1 and itself (e.g., 2, 3, 5, 7).' },
    { title: 'Divisible by 3/5/7/10', text: 'The number can be divided by 3, 5, 7, or 10 with no remainder (e.g., 15 is divisible by 5).' },
    { title: 'Square / Cube Number', text: 'The number is a square or cube (e.g., 9 = 3×3, 27 = 3×3×3).' },
    { title: 'Sum of Digits', text: 'The sum of all digits in the number (e.g., 123 → 1+2+3=6).' },
    { title: 'Digits', text: 'How many digits the number has, and its first/last digit.' }
];

/** The one Easter Egg list (#88): id, message, icon, priority. */
export const EASTER_EGGS = [
    { id: 'beginners_luck', message: "Beginner's luck… or are you a genius in disguise? 🎓🕵️", icon: '🎓', priority: 10 },
    { id: 'calculated', message: 'Calculated… maybe. 🤔📐', icon: '🤔', priority: 9 },
    { id: 'stop_showing_off', message: 'Stop showing off. We get it. 😎', icon: '😎', priority: 8 },
    { id: 'no_hints_master', message: "You either know what you're doing... or you're way too proud. 😏", icon: '😏', priority: 7 },
    { id: 'witchcraft', message: 'Is this… luck or witchcraft? 🔮', icon: '🔮', priority: 6 },
    { id: 'just_vibes', message: 'No logic. No plan. Just vibes. ✨', icon: '✨', priority: 5 },
    { id: 'spray_pray', message: 'Spray and pray, huh? 💥🎯', icon: '💥', priority: 4 },
    { id: 'qa_engineer', message: "Testing the boundaries? You'd make a great QA engineer. ⌨️", icon: '⌨️', priority: 3 },
    { id: 'emotional_hotcold', message: "You're playing emotional hot/cold. 😵‍💫", icon: '😵‍💫', priority: 2 },
    { id: 'colder_ex', message: 'Colder than your ex! 🧊💔', icon: '🧊', priority: 1 },
    { id: 'meta_guess', message: "Guessing the number of your own guess? That's deep. 🌀", icon: '🌀', priority: 0 }
];
export const EASTER_EGG_BY_ID = Object.fromEntries(EASTER_EGGS.map(e => [e.id, e]));
