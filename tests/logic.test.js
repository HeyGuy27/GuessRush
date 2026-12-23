import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    calculateScore, parseGuessInput, dailyNumberForDate, dailyDateString,
    getDailyNumber, deepClone, serializeValue, deserializeValue, escapeHtml,
    evaluateAchievementTier, isGameMasterEarned, isGameOver,
    achievementDescriptions, DAILY_MIN, DAILY_MAX, DAILY_ATTEMPTS
} from '../logic.js';
import { getGameState, setGameState } from '../state.js';

// --- Scoring ---
test('score: first guess, instant, easy is 1000', () => {
    assert.equal(calculateScore({ numGuesses: 1, winTime: 0, usedHelp: false, difficulty: 'easy' }), 1000);
});
test('score: guesses, time and hint subtract', () => {
    // 1000 - 50*3 - 2*10 - 100 = 730
    assert.equal(calculateScore({ numGuesses: 4, winTime: 10, usedHelp: true, difficulty: 'easy' }), 730);
});
test('score: difficulty multipliers apply', () => {
    assert.equal(calculateScore({ numGuesses: 1, winTime: 0, usedHelp: false, difficulty: 'medium' }), 1200);
    assert.equal(calculateScore({ numGuesses: 1, winTime: 0, usedHelp: false, difficulty: 'hard' }), 1400);
    assert.equal(calculateScore({ numGuesses: 1, winTime: 0, usedHelp: false, difficulty: 'chaos' }), 1600);
});
test('score: never below zero', () => {
    assert.equal(calculateScore({ numGuesses: 30, winTime: 600, usedHelp: true, difficulty: 'easy' }), 0);
});

// --- Strict validation ---
test('validation: plain integer in range is accepted', () => {
    assert.deepEqual(parseGuessInput('42', 1, 100), { ok: true, value: 42 });
    assert.deepEqual(parseGuessInput(' 7 ', 1, 100), { ok: true, value: 7 });
});
test('validation: trailing junk and exponents are rejected', () => {
    assert.equal(parseGuessInput('12abc', 1, 100).ok, false);
    assert.equal(parseGuessInput('1e3', 1, 10000).ok, false);
    assert.equal(parseGuessInput('0x10', 1, 100).ok, false);
});
test('validation: floats and empty input are rejected', () => {
    assert.equal(parseGuessInput('3.5', 1, 100).ok, false);
    assert.equal(parseGuessInput('', 1, 100).ok, false);
    assert.equal(parseGuessInput('   ', 1, 100).ok, false);
    assert.equal(parseGuessInput(null, 1, 100).ok, false);
});
test('validation: out of range is rejected with its own reason', () => {
    assert.equal(parseGuessInput('0', 1, 100).reason, 'out-of-range');
    assert.equal(parseGuessInput('101', 1, 100).reason, 'out-of-range');
    assert.equal(parseGuessInput('-5', 1, 100).reason, 'out-of-range');
});

// --- Daily determinism ---
test('daily: same UTC date always gives the same number', () => {
    assert.equal(dailyNumberForDate('2026-12-23'), dailyNumberForDate('2026-12-23'));
    assert.equal(getDailyNumber(new Date('2026-12-23T23:59:59Z')), dailyNumberForDate('2026-12-23'));
    assert.equal(getDailyNumber(new Date('2026-12-23T00:00:01Z')), dailyNumberForDate('2026-12-23'));
});
test('daily: seed is the UTC date string', () => {
    assert.equal(dailyDateString(new Date('2026-01-02T03:04:05Z')), '2026-01-02');
});
test('daily: number is always within the fixed 1-100 range', () => {
    assert.equal(DAILY_MIN, 1);
    assert.equal(DAILY_MAX, 100);
    assert.equal(DAILY_ATTEMPTS, 12);
    for (let day = 0; day < 366; day++) {
        const date = new Date(Date.UTC(2026, 0, 1 + day));
        const n = getDailyNumber(date);
        assert.ok(Number.isInteger(n) && n >= DAILY_MIN && n <= DAILY_MAX, `day ${day}: ${n}`);
    }
});
test('daily: different days do not all share one number', () => {
    const values = new Set();
    for (let day = 0; day < 60; day++) {
        values.add(getDailyNumber(new Date(Date.UTC(2026, 0, 1 + day))));
    }
    assert.ok(values.size > 30, `only ${values.size} distinct values in 60 days`);
});

// --- State clone / serialization ---
test('clone: Set and Infinity survive deepClone', () => {
    const original = { achievements: new Set(['First Win']), bestScore: Infinity, nested: { t: -Infinity } };
    const clone = deepClone(original);
    assert.ok(clone.achievements instanceof Set);
    assert.deepEqual([...clone.achievements], ['First Win']);
    assert.equal(clone.bestScore, Infinity);
    assert.equal(clone.nested.t, -Infinity);
});
test('clone: mutating the clone does not touch the original', () => {
    const original = { achievements: new Set(['A']), stats: { gamesWon: 1 } };
    const clone = deepClone(original);
    clone.achievements.add('B');
    clone.stats.gamesWon = 99;
    assert.deepEqual([...original.achievements], ['A']);
    assert.equal(original.stats.gamesWon, 1);
});
test('state: getGameState preserves achievements, bot guesses and Infinity', () => {
    setGameState(s => ({
        ...s,
        achievements: new Set(['First Win', 'Lucky Guess']),
        botGuessedNumbers: new Set([3, 7]),
        maxAttempts: Infinity,
        stats: { ...s.stats, bestScore: Infinity }
    }));
    const state = getGameState();
    assert.ok(state.achievements instanceof Set);
    assert.equal(state.achievements.size, 2);
    assert.ok(state.botGuessedNumbers instanceof Set);
    assert.deepEqual([...state.botGuessedNumbers].sort(), [3, 7]);
    assert.equal(state.maxAttempts, Infinity);
    assert.equal(state.stats.bestScore, Infinity);
    // A round-trip through setGameState must not empty them either.
    setGameState(s => ({ ...s, attemptsLeft: 5 }));
    assert.equal(getGameState().achievements.size, 2);
    assert.equal(getGameState().botGuessedNumbers.size, 2);
});
test('serialization: Set/Infinity/NaN round-trip through JSON', () => {
    const value = { a: new Set([1, 2]), b: Infinity, c: -Infinity, d: NaN, e: [Infinity] };
    const restored = deserializeValue(JSON.parse(JSON.stringify(serializeValue(value))));
    assert.ok(restored.a instanceof Set);
    assert.deepEqual([...restored.a], [1, 2]);
    assert.equal(restored.b, Infinity);
    assert.equal(restored.c, -Infinity);
    assert.ok(Number.isNaN(restored.d));
    assert.equal(restored.e[0], Infinity);
});
test('serialization: legacy plain JSON passes through unchanged', () => {
    const legacy = { gamesWon: 3, modesWon: { classic: 2 }, name: 'Guy' };
    assert.deepEqual(deserializeValue(JSON.parse(JSON.stringify(legacy))), legacy);
});
test('storage: setItem/getItem round-trip Infinity and Set', async () => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };
    const { setItem, getItem } = await import('../storage.js');
    setItem('guessRushStats', { bestScore: Infinity, seen: new Set(['x']) });
    const loaded = getItem('guessRushStats');
    assert.equal(loaded.bestScore, Infinity);
    assert.ok(loaded.seen instanceof Set);
    assert.deepEqual([...loaded.seen], ['x']);
});

// --- Achievements ---
test('Range Master: larger range earns higher tier', () => {
    assert.equal(evaluateAchievementTier('Range Master', { range: 100 }), 'bronze');
    assert.equal(evaluateAchievementTier('Range Master', { range: 250 }), 'silver');
    assert.equal(evaluateAchievementTier('Range Master', { range: 500 }), 'gold');
    assert.equal(evaluateAchievementTier('Range Master', { range: 1000 }), 'platinum');
    assert.equal(evaluateAchievementTier('Range Master', { range: 50 }), null);
});
test('Help Seeker: more hints earn higher tier, platinum is most hints', () => {
    assert.equal(evaluateAchievementTier('Help Seeker', { hintsUsed: 0 }), null);
    assert.equal(evaluateAchievementTier('Help Seeker', { hintsUsed: 1 }), 'bronze');
    assert.equal(evaluateAchievementTier('Help Seeker', { hintsUsed: 2 }), 'silver');
    assert.equal(evaluateAchievementTier('Help Seeker', { hintsUsed: 3 }), 'gold');
    assert.equal(evaluateAchievementTier('Help Seeker', { hintsUsed: 4 }), 'platinum');
    assert.equal(evaluateAchievementTier('Help Seeker', { hintsUsed: 9 }), 'platinum');
});
test('Perfect Score: higher score earns higher tier', () => {
    const base = { numGuesses: 5, usedHelp: false, difficulty: 'easy' };
    assert.equal(evaluateAchievementTier('Perfect Score', { ...base, score: 100 }), null);
    assert.equal(evaluateAchievementTier('Perfect Score', { ...base, score: 800 }), 'bronze');
    assert.equal(evaluateAchievementTier('Perfect Score', { ...base, score: 1000 }), 'silver');
    assert.equal(evaluateAchievementTier('Perfect Score', { ...base, score: 1250 }), 'gold');
});
test('Perfect Score platinum: first guess, no hints, hard', () => {
    assert.equal(
        evaluateAchievementTier('Perfect Score',
            { score: 1400, numGuesses: 1, usedHelp: false, difficulty: 'hard' }),
        'platinum');
    assert.notEqual(
        evaluateAchievementTier('Perfect Score',
            { score: 1400, numGuesses: 1, usedHelp: true, difficulty: 'hard' }),
        'platinum');
    assert.notEqual(
        evaluateAchievementTier('Perfect Score',
            { score: 1000, numGuesses: 1, usedHelp: false, difficulty: 'easy' }),
        'platinum');
});
test('Speed Demon: fastest time earns the highest tier', () => {
    assert.equal(evaluateAchievementTier('Speed Demon', { winTime: 29 }), 'bronze');
    assert.equal(evaluateAchievementTier('Speed Demon', { winTime: 19 }), 'silver');
    assert.equal(evaluateAchievementTier('Speed Demon', { winTime: 9 }), 'gold');
    assert.equal(evaluateAchievementTier('Speed Demon', { winTime: 4 }), 'platinum');
    assert.equal(evaluateAchievementTier('Speed Demon', { winTime: 45 }), null);
});
test('Game Master requires every other achievement', () => {
    const all = Object.keys(achievementDescriptions).filter(n => n !== 'Game Master');
    assert.equal(isGameMasterEarned(new Set(all)), true);
    assert.equal(isGameMasterEarned(new Set(all.slice(1))), false);
    assert.equal(isGameMasterEarned(new Set()), false);
    assert.equal(
        evaluateAchievementTier('Game Master', { allOtherAchievementsEarned: true }),
        'platinum');
    assert.equal(
        evaluateAchievementTier('Game Master', { allOtherAchievementsEarned: false }),
        null);
});
test('Persistent platinum: last attempt without hints', () => {
    assert.equal(
        evaluateAchievementTier('Persistent',
            { numGuesses: 12, maxAttempts: 12, usedHelp: false }),
        'platinum');
    assert.equal(
        evaluateAchievementTier('Persistent',
            { numGuesses: 12, maxAttempts: 12, usedHelp: true }),
        'gold');
});
test('Total Wins tiers increase with wins', () => {
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 1 }), 'bronze');
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 10 }), 'silver');
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 25 }), 'gold');
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 50 }), 'platinum');
});

// --- Guards / escaping ---
test('gameOver guard reflects the flag', () => {
    assert.equal(isGameOver({ gameOver: true }), true);
    assert.equal(isGameOver({ gameOver: false }), false);
    assert.equal(isGameOver({}), false);
    assert.equal(isGameOver(null), false);
});
test('escapeHtml neutralizes markup in player names', () => {
    assert.equal(
        escapeHtml('<img src=x onerror="alert(1)">'),
        '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    assert.equal(escapeHtml("a & b's"), 'a &amp; b&#39;s');
    assert.equal(escapeHtml('Guy'), 'Guy');
});
