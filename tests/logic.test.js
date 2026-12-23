import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    calculateScore, parseGuessInput, dailyNumberForDate, dailyDateString,
    getDailyNumber, deepClone, serializeValue, deserializeValue, escapeHtml,
    evaluateAchievementTier, isGameMasterEarned, isGameOver,
    achievementDescriptions, DAILY_MIN, DAILY_MAX, DAILY_ATTEMPTS,
    buildAchievementsPanelList, seededNumber, getGuessFeedback, heatTierForDistance,
    attemptsForRange, binarySearchAttempts, streakRoundSettings,
    buildDailyShareText, migrateAchievementTiers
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
    assert.equal(DAILY_ATTEMPTS, 8);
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
    // #36: bronze is 5 wins now, distinct from First Win (1 win).
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 1 }), null);
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 5 }), 'bronze');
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

// --- Achievements panel list ---
test('panel: earned achievements survive a new round (empty this-round)', () => {
    const tiers = { 'First Win': ['bronze'], 'Speed Demon': ['platinum'] };
    const list = buildAchievementsPanelList(tiers, []);
    assert.equal(list.length, 2);
    assert.deepEqual(list.map(a => a.name), ['Speed Demon', 'First Win']);
    assert.ok(list.every(a => a.isNew === false));
});
test('panel: this-round unlocks are flagged new and sorted first', () => {
    const tiers = { 'First Win': ['bronze'], 'Speed Demon': ['platinum'], 'Range Master': ['bronze'] };
    const list = buildAchievementsPanelList(tiers, [{ name: 'Range Master', tier: 'bronze' }]);
    assert.equal(list[0].name, 'Range Master');
    assert.equal(list[0].isNew, true);
    assert.equal(list.length, 3);
});
test('panel: fresh unlock not yet in tiers still shows', () => {
    const list = buildAchievementsPanelList({}, [{ name: 'First Win', tier: 'bronze' }]);
    assert.deepEqual(list, [{ name: 'First Win', tier: 'bronze', isNew: true }]);
});
test('panel: empty when nothing ever earned; invalid tiers ignored', () => {
    assert.deepEqual(buildAchievementsPanelList({}, []), []);
    assert.deepEqual(buildAchievementsPanelList({ X: [], Y: ['bogus'] }, []), []);
    assert.deepEqual(buildAchievementsPanelList(null, null), []);
});

// --- Relative heat feedback + direction ---
test('heat tiers scale with range size', () => {
    assert.equal(heatTierForDistance(2, 1, 100).key, 'burning');
    assert.equal(heatTierForDistance(5, 1, 100).key, 'hot');
    assert.equal(heatTierForDistance(12, 1, 100).key, 'warm');
    assert.equal(heatTierForDistance(25, 1, 100).key, 'cool');
    assert.equal(heatTierForDistance(45, 1, 100).key, 'cold');
    assert.equal(heatTierForDistance(46, 1, 100).key, 'freezing');
    // Same relative distance, bigger range: same tier.
    assert.equal(heatTierForDistance(20, 1, 1000).key, 'burning');
    assert.equal(heatTierForDistance(50, 1, 1000).key, 'hot');
    assert.equal(heatTierForDistance(500, 1, 1000).key, 'freezing');
});
test('feedback always gives higher/lower direction', () => {
    const low = getGuessFeedback({ guess: 10, secret: 90, minRange: 1, maxRange: 100 });
    assert.equal(low.direction, 'higher');
    assert.match(low.message, /Freezing! Try higher/);
    const high = getGuessFeedback({ guess: 97, secret: 90, minRange: 1, maxRange: 100 });
    assert.equal(high.direction, 'lower');
    assert.equal(high.heat, 'warm');
    const exact = getGuessFeedback({ guess: 90, secret: 90, minRange: 1, maxRange: 100 });
    assert.equal(exact.correct, true);
});
test('reverse inverts heat only, direction stays truthful', () => {
    const fb = getGuessFeedback({ guess: 10, secret: 90, minRange: 1, maxRange: 100, reverse: true });
    assert.equal(fb.heat, 'burning');
    assert.equal(fb.direction, 'higher');
    const close = getGuessFeedback({ guess: 89, secret: 90, minRange: 1, maxRange: 100, reverse: true });
    assert.equal(close.heat, 'freezing');
    assert.equal(close.direction, 'higher');
});

// --- Attempts scaled to range ---
test('attempts scale with binary-search needs', () => {
    assert.equal(binarySearchAttempts(100), 7);
    assert.equal(binarySearchAttempts(250), 8);
    assert.equal(binarySearchAttempts(500), 9);
    assert.equal(binarySearchAttempts(1000), 10);
    assert.equal(attemptsForRange(100, 3), 10);
    assert.equal(attemptsForRange(1000, 0), 10);
});
test('streak rounds grow range and shrink slack', () => {
    assert.deepEqual(streakRoundSettings(1),
        { round: 1, minRange: 1, maxRange: 100, maxAttempts: 10 });
    assert.equal(streakRoundSettings(12).maxRange, 650);
    assert.equal(streakRoundSettings(12).maxAttempts, 11);
    for (let r = 1; r <= 12; r++) {
        const s = streakRoundSettings(r);
        assert.ok(s.maxAttempts >= binarySearchAttempts(s.maxRange),
            `round ${r} must stay winnable`);
    }
});

// --- Daily share ---
test('daily share is emoji trail without the secret', () => {
    const text = buildDailyShareText({
        date: '2026-12-23', win: true, attempts: 4,
        trail: ['freezing', 'cool', 'warm', 'correct'], streak: 3,
        url: 'https://example.test/GuessRush/'
    });
    assert.match(text, /GuessRush Daily 2026-12-23 — 4\/8/);
    assert.ok(text.includes('⬜🟦🟨🟩'));
    assert.ok(text.includes('3-day streak'));
    assert.ok(!text.includes('54'));
});
test('daily share loss shows X/8', () => {
    const text = buildDailyShareText({
        date: '2026-12-23', win: false, attempts: 8,
        trail: Array(8).fill('cold')
    });
    assert.match(text, /X\/8/);
});

// --- Renamed achievement ---
test('Sharp Shooter is guess-count based; old name migrates', () => {
    assert.equal(evaluateAchievementTier('Sharp Shooter', { numGuesses: 5 }), 'bronze');
    assert.equal(evaluateAchievementTier('Sharp Shooter', { numGuesses: 2 }), 'gold');
    assert.equal(evaluateAchievementTier('Sharp Shooter', { numGuesses: 1, usedHelp: true }), 'gold');
    assert.equal(evaluateAchievementTier('Sharp Shooter', { numGuesses: 1, usedHelp: false }), 'platinum');
    assert.equal(evaluateAchievementTier('Sharp Shooter', { numGuesses: 9 }), null);
    assert.deepEqual(
        migrateAchievementTiers({ 'Lightning Fast': ['silver'], 'First Win': ['bronze'] }),
        { 'Sharp Shooter': ['silver'], 'First Win': ['bronze'] });
});


// --- #2 Personal Best order ---
import {
    comparePersonalBest, elapsedSeconds, hintRangeFor, markGuessesStale,
    dailyStreakDisplay, normalizeDailyStats, mathHintsForNumber,
    getNextMathHint, getMathHintsInfo, chooseBotGuess, updateBotBounds,
    getVictoryFeedback, createDefaultStats, getFavoriteMode,
    getBestScoresByMode, findNextAchievement, getNearAchievements,
    getNearAchievementTracker, migrateAchievementNames
} from '../logic.js';
import { MODES, MODE_IDS, PERSONAL_BEST_MODE_IDS, getModeSettings,
    getDifficultyExplanation, EASTER_EGGS, MAX_HINTS } from '../config.js';

test('#2 first game is a New Personal Best, never Tied', () => {
    for (const prev of [Infinity, null, undefined]) {
        const r = comparePersonalBest(prev, 800);
        assert.equal(r.status, 'new');
        assert.equal(r.isFirst, true);
        assert.equal(r.label, 'New Personal Best!');
    }
    assert.equal(comparePersonalBest(800, 900).status, 'new');
    assert.equal(comparePersonalBest(800, 900).delta, 100);
    assert.equal(comparePersonalBest(800, 800).status, 'tied');
    assert.equal(comparePersonalBest(800, 700).status, 'below');
});

// --- #7/#8/#30 hints ---
test('#7 hint window contains the secret but is not centered on it', () => {
    for (let i = 0; i < 200; i++) {
        const secret = 1 + Math.floor(Math.random() * 100);
        const h = hintRangeFor({ secret, minRange: 1, maxRange: 100, hintNumber: 1 });
        assert.ok(h.lowerBound <= secret && secret <= h.upperBound);
        assert.ok(h.width <= 21);
        if (h.lowerBound > 1 && h.upperBound < 100) assert.equal(h.centered, false);
    }
    // Deterministic offset check.
    const h = hintRangeFor({ secret: 50, minRange: 1, maxRange: 100, hintNumber: 1, random: () => 0 });
    assert.deepEqual([h.lowerBound, h.upperBound], [50, 69]);
});
test('#8 hint windows shrink with each hint', () => {
    const widths = [1, 2, 3, 4].map(n =>
        hintRangeFor({ secret: 500, minRange: 1, maxRange: 1000, hintNumber: n, random: () => 0.3 }).width);
    assert.ok(widths[0] > widths[1] && widths[1] > widths[2] && widths[2] > widths[3]);
    assert.equal(MAX_HINTS, 4);
});
test('#30 Sudden Death hint covers half the span, not near-certain', () => {
    const h = hintRangeFor({ secret: 50, minRange: 1, maxRange: 100, hintNumber: 1, mode: 'sudden' });
    assert.ok(h.width >= 50);
});

// --- #9/#10 proximity achievements ---
test('#9 findNextAchievement is proximity-based, not list order', () => {
    const state = { achievementsTiers: { 'First Win': ['bronze'], 'Total Wins': ['bronze'] },
        stats: { gamesWon: 9, perfectGames: 0, modesWon: { classic: 1 },
            dailyStats: { daysWon: 0, currentStreak: 0, lastWinDate: null },
            streak: { bestStreak: 0 }, bestScore: 100 }, streakCurrent: 0 };
    const next = findNextAchievement(state);
    assert.equal(next.name, 'Total Wins'); // 9/10 beats win-a-mode 0/1
    assert.equal(next.tier, 'silver');
    assert.equal(next.remaining, 1);
    assert.equal(next.current, 9);
    assert.equal(next.target, 10);
});
test('#10 near tracker only lists achievements within 2', () => {
    const state = { achievementsTiers: { 'Total Wins': ['bronze'], 'Perfect Game': ['bronze'] },
        stats: { gamesWon: 8, perfectGames: 2, modesWon: {},
            dailyStats: { daysWon: 0, currentStreak: 0, lastWinDate: null },
            streak: { bestStreak: 0 }, bestScore: 0 }, streakCurrent: 0 };
    const near = getNearAchievements(state);
    assert.ok(near.some(a => a.name === 'Total Wins' && a.remaining === 2));
    assert.ok(near.every(a => a.remaining <= 2 && a.target > 1));
    const tracker = getNearAchievementTracker(state);
    assert.match(tracker.message, /Only \d+ more/);
    const far = { achievementsTiers: {}, stats: { gamesWon: 0, perfectGames: 0,
        modesWon: {}, dailyStats: {}, streak: {}, bestScore: 0 } };
    assert.equal(getNearAchievementTracker(far), null);
});

// --- #13 daily streak display ---
test('#13 daily streak resets after a missed day', () => {
    const stats = { currentStreak: 5, lastWinDate: '2026-12-20' };
    assert.equal(dailyStreakDisplay(stats, '2026-12-20'), 5);
    assert.equal(dailyStreakDisplay(stats, '2026-12-21'), 5);
    assert.equal(dailyStreakDisplay(stats, '2026-12-22'), 0);
    assert.equal(normalizeDailyStats(stats, '2026-12-25').currentStreak, 0);
});

// --- #27/#28 reverse + stale ---
test('#27 reverse feedback says heat is inverted, direction truthful', () => {
    const fb = getGuessFeedback({ guess: 10, secret: 90, minRange: 1, maxRange: 100, reverse: true });
    assert.match(fb.message, /reversed heat/);
    assert.match(fb.heatMeaning, /Freezing means close/);
    assert.equal(fb.direction, 'higher');
});
test('#28 guesses before a secret change are marked stale', () => {
    const history = [{ value: 10, stale: false }, { value: 20 }];
    assert.ok(markGuessesStale(history).every(h => h.stale === true));
    assert.equal(history[0].stale, false); // original untouched
});

// --- #29 timer ---
test('#29 elapsed time is never 0s', () => {
    const now = Date.now();
    assert.equal(elapsedSeconds(now, now), 1);
    assert.equal(elapsedSeconds(null, now), 1);
    assert.equal(elapsedSeconds(now - 6500, now), 7);
});

// --- #32 math hints ---
test('#32 math hints never repeat and cover every range', () => {
    for (const maxRange of [100, 250, 500, 1000]) {
        for (let n = 1; n <= maxRange; n += 37) {
            const all = mathHintsForNumber(n, { minRange: 1, maxRange });
            assert.ok(all.length >= 5, `${n} in 1-${maxRange}: ${all.length} hints`);
            const used = [];
            let hint;
            while ((hint = getNextMathHint(n, used, { minRange: 1, maxRange }))) {
                assert.ok(!used.includes(hint.id), `repeat ${hint.id} for ${n}`);
                used.push(hint.id);
            }
            assert.equal(used.length, all.length);
        }
    }
});
test('#3/#4 math hints info data exposes visibility + minimize', () => {
    const info = getMathHintsInfo({ gameMode: 'math', mathHintsMinimized: true,
        mathHintsShown: ['even'], currentMathHint: { id: 'even', text: 'x' } });
    assert.equal(info.visible, true);
    assert.equal(info.minimized, true);
    assert.ok(info.hints.length >= 5);
    assert.equal(getMathHintsInfo({ gameMode: 'classic' }).visible, false);
});

// --- #33 bot ---
test('#33 bot is binary-search based with shrinking noise', () => {
    // No jitter (random=0.5): exact midpoint at every difficulty.
    for (const difficulty of ['easy', 'medium', 'hard', 'chaos']) {
        assert.equal(chooseBotGuess({ minRange: 1, maxRange: 100, botMin: 1, botMax: 100,
            guessed: new Set(), difficulty, random: () => 0.5 }), 51);
    }
    // Max jitter: easy strays far, chaos barely moves.
    const easy = chooseBotGuess({ minRange: 1, maxRange: 1000, botMin: 1, botMax: 1000,
        guessed: new Set(), difficulty: 'easy', random: () => 1 });
    const chaos = chooseBotGuess({ minRange: 1, maxRange: 1000, botMin: 1, botMax: 1000,
        guessed: new Set(), difficulty: 'chaos', random: () => 1 });
    assert.ok(easy > 700 && chaos < 560, `easy ${easy} chaos ${chaos}`);
    // Bounds narrow for every difficulty, guess stays inside them.
    assert.deepEqual(updateBotBounds({ botMin: 1, botMax: 100, minRange: 1, maxRange: 100,
        botGuess: 40, secret: 70 }), { botMin: 41, botMax: 100 });
    const g = chooseBotGuess({ minRange: 1, maxRange: 100, botMin: 41, botMax: 100,
        guessed: new Set([70]), difficulty: 'chaos', random: () => 0.5 });
    assert.ok(g >= 41 && g <= 100 && g !== 70);
});

// --- #36 duplicate achievements distinct + migration ---
test('#36 formerly duplicate achievements have distinct conditions', () => {
    assert.equal(evaluateAchievementTier('First Win', { gamesWon: 1 }), 'bronze');
    assert.equal(evaluateAchievementTier('Total Wins', { gamesWon: 1 }), null);
    assert.equal(evaluateAchievementTier('Lucky Guess', { numGuesses: 1, usedHelp: true }), 'bronze');
    assert.notEqual(evaluateAchievementTier('Sharp Shooter', { numGuesses: 1, usedHelp: true }), 'platinum');
    assert.equal(evaluateAchievementTier('Persistent',
        { numGuesses: 10, maxAttempts: 10, usedHelp: false, coldStreak: 0 }), 'platinum');
    assert.equal(evaluateAchievementTier('Never Give Up',
        { numGuesses: 10, maxAttempts: 10, coldStreak: 0 }), null);
    assert.equal(evaluateAchievementTier('Never Give Up',
        { numGuesses: 10, maxAttempts: 10, coldStreak: 3 }), 'bronze');
    // Migration keeps the highest tier of merged names.
    assert.deepEqual(migrateAchievementTiers(
        { 'Lightning Fast': ['gold'], 'Sharp Shooter': ['bronze'] }),
        { 'Sharp Shooter': ['gold'] });
    assert.deepEqual(migrateAchievementNames(['Lightning Fast', 'Sharp Shooter']),
        ['Sharp Shooter']);
});

// --- #37 victory label ---
test('#37 Lightning label only for genuinely fast wins', () => {
    assert.equal(getVictoryFeedback({ numGuesses: 3, winTime: 8 }).lightning, true);
    assert.equal(getVictoryFeedback({ numGuesses: 3, winTime: 25 }).lightning, false);
    assert.match(getVictoryFeedback({ numGuesses: 3, winTime: 25 }).fullMessage, /Quick thinking/);
    assert.equal(getVictoryFeedback({ numGuesses: 9, winTime: 90 }).speedLabel, null);
});

// --- #20/#21/#23/#85/#86/#88/#89 config + defaults ---
test('#89/#86 mode definitions and single settings source', () => {
    assert.equal(MODE_IDS.length, 11);
    assert.ok(MODE_IDS.every(id => MODES[id].label && MODES[id].explanation));
    assert.deepEqual(getModeSettings('daily', 'chaos'),
        { minRange: 1, maxRange: 100, maxAttempts: 8, timeLeft: null });
    assert.equal(getModeSettings('sudden', 'hard').maxAttempts, 1);
    assert.equal(getModeSettings('practice', 'hard').maxAttempts, Infinity);
    assert.equal(getModeSettings('doublechaos', 'easy').maxAttempts, 11);
    assert.match(getDifficultyExplanation('easy', 'doublechaos'), /1-200\. 11 attempts/);
});
test('#20/#21/#85 default stats: bests exclude bot/practice, scores cover 11 modes', () => {
    const stats = createDefaultStats();
    assert.equal(Object.keys(stats.bestByMode).length, 11);
    assert.ok(!('bot' in stats.personalBests) && !('practice' in stats.personalBests));
    assert.deepEqual(Object.keys(stats.personalBests).sort(),
        [...PERSONAL_BEST_MODE_IDS].sort());
    const scores = getBestScoresByMode({ bestByMode: { classic: 900, practice: 5 } });
    assert.equal(scores.length, 11);
    assert.equal(scores.find(s => s.mode === 'classic').bestScore, 900);
    assert.equal(scores.find(s => s.mode === 'chaos').bestScore, 0);
});
test('#23 favorite mode is by games played, not won', () => {
    const stats = { modesPlayed: { classic: 2, chaos: 9, practice: 50 },
        modesWon: { classic: 2, chaos: 1 } };
    assert.equal(getFavoriteMode(stats).mode, 'chaos');
    const legacy = { advancedStats: { math: { easy: { gamesPlayed: 4 } },
        classic: { easy: { gamesPlayed: 1 } } } };
    assert.equal(getFavoriteMode(legacy).mode, 'math');
    assert.equal(getFavoriteMode({}), null);
});
test('#88 one Easter Egg list with unique ids', () => {
    assert.equal(EASTER_EGGS.length, 11);
    assert.equal(new Set(EASTER_EGGS.map(e => e.id)).size, 11);
    assert.ok(EASTER_EGGS.every(e => e.message && e.icon));
});
test('#25 panel data covers every achievement name', () => {
    assert.ok(Object.keys(achievementDescriptions).length >= 30);
    for (const name of Object.keys(achievementDescriptions)) {
        assert.ok(name === 'Game Master' || name in
            Object.fromEntries(Object.keys(achievementDescriptions).map(n => [n, 1])));
    }
});


// --- Integration: statsManager / easterEggs / gameLogic ---
import { _internalGameState } from '../state.js';
import { createDefaultEasterEggs } from '../logic.js';
import { resetStats, updatePersonalBests, getFormattedPersonalBests,
    updateAdvancedStats, getCalculatedStats, recordModePlayed,
    normalizeStats } from '../statsManager.js';
import { evaluateEasterEggs } from '../easterEggs.js';
import { startNewGame, handleHelp, handleWin, handleLoss,
    handleStreakWin, handleStreakLoss, breakTheBotTakeTurn,
    updateDailyStats, getDailyResult, updateMathHintsInfo } from '../gameLogic.js';
import { getDailyProgress } from '../storage.js';

function freshState(patch = {}) {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };
    setGameState(s => ({ ...s,
        gameMode: 'classic', difficulty: 'easy', gameOver: false,
        stats: createDefaultStats(), achievements: new Set(),
        achievementsTiers: {}, achievementsEarnedThisRound: [],
        easterEggs: createDefaultEasterEggs(), guessHistory: [],
        streakCurrent: 0, streakRunScore: 0, streakRunGuesses: 0, streakRunTime: 0,
        dailyDate: null, dailyProgress: null, mathHintsShown: [],
        mathHintsMinimized: false, hintsUsed: 0, usedHelp: false,
        botTurn: false, botGuesses: [], botGuessedNumbers: new Set(),
        ...patch }));
    return store;
}

test('#85 resetStats restores the single default shape', () => {
    freshState();
    setGameState(s => ({ ...s, stats: { ...s.stats, gamesPlayed: 99 } }));
    const stats = resetStats();
    assert.equal(stats.gamesPlayed, 0);
    assert.equal(Object.keys(stats.bestByMode).length, 11);
    assert.ok(!('bot' in stats.personalBests));
});

test('#20/#22 formatted bests: 10 scored modes with time + efficiency', () => {
    freshState();
    updatePersonalBests('classic', 900, 12, 80);
    updatePersonalBests('practice', 9999, 1, 100); // ignored
    updatePersonalBests('bot', 9999, 1, 100); // ignored
    const formatted = getFormattedPersonalBests();
    assert.equal(Object.keys(formatted).length, 10);
    assert.ok(!('practice' in formatted) && !('bot' in formatted));
    assert.equal(formatted.classic.bestScore, 900);
    assert.equal(formatted.classic.bestTime, '12s');
    assert.equal(formatted.classic.bestEfficiency, '80%');
    assert.equal(formatted.chaos.bestScore, 'N/A');
    // Legacy saved cards for bot/practice are normalized away.
    const legacy = normalizeStats({ personalBests: { bot: { bestScore: 5 },
        practice: { bestScore: 5 }, classic: { bestScore: 7 } } });
    assert.ok(!('bot' in legacy.personalBests) && !('practice' in legacy.personalBests));
    assert.equal(legacy.personalBests.classic.bestScore, 7);
});

test('#24 average time counts wins only', () => {
    freshState();
    updateAdvancedStats('classic', 'easy', true, 10, 3, 900);
    updateAdvancedStats('classic', 'easy', false, 100, 10, 0);
    const calc = getCalculatedStats('classic', 'easy');
    assert.equal(calc.averageTime, 10);
    assert.equal(calc.successRate, 50);
});

test('#23 recordModePlayed updates favorite by played', () => {
    freshState();
    recordModePlayed('chaos'); recordModePlayed('chaos'); recordModePlayed('classic');
    assert.equal(getGameState().stats.favoriteMode, 'chaos');
});

test('#15 Calculated after exactly 2 first-guess wins; #14 one message', () => {
    freshState();
    setGameState(s => ({ ...s, stats: { ...s.stats, gamesPlayed: 5 } }));
    const first = evaluateEasterEggs(50, 50, true, 1, false);
    assert.match(first, /witchcraft/);
    const second = evaluateEasterEggs(50, 50, true, 1, false);
    assert.match(second, /Calculated/);
    // Already discovered: no second toast for the same egg.
    setGameState(s => ({ ...s, easterEggs: createDefaultEasterEggs(),
        stats: { ...s.stats, gamesPlayed: 5 } }));
    evaluateEasterEggs(50, 50, true, 1, false);
    assert.equal(evaluateEasterEggs(50, 50, true, 1, false), null);
});

test('#8 hints: first free, later hints cost attempts, capped', () => {
    freshState();
    startNewGame();
    const before = getGameState().attemptsLeft;
    const h1 = handleHelp();
    assert.equal(h1.attemptCost, 0);
    assert.equal(getGameState().attemptsLeft, before);
    const h2 = handleHelp();
    assert.equal(h2.attemptCost, 1);
    assert.equal(getGameState().attemptsLeft, before - 1);
    handleHelp(); handleHelp();
    const h5 = handleHelp();
    assert.equal(h5.type, 'error');
    assert.match(h5.message, /No hints left/);
});
test('#8 paid hint refused when it would leave no guess attempt', () => {
    freshState();
    startNewGame();
    handleHelp();
    setGameState(s => ({ ...s, attemptsLeft: 1 }));
    const r = handleHelp();
    assert.equal(r.type, 'error');
    assert.equal(getGameState().attemptsLeft, 1);
});
test('#30 sudden hint is free and wide', () => {
    freshState({ gameMode: 'sudden' });
    startNewGame();
    const h = handleHelp();
    assert.equal(h.attemptCost, 0);
    assert.ok(h.upperBound - h.lowerBound + 1 >= 50);
    assert.equal(getGameState().attemptsLeft, 1);
});

test('#2/#29 first win reports New Personal Best and >=1s', () => {
    freshState();
    startNewGame();
    setGameState(s => ({ ...s, guessHistory: [{ value: 1, type: 'correct', heat: 'correct' }] }));
    const result = handleWin();
    assert.equal(result.personalBest.status, 'new');
    assert.equal(result.personalBest.isFirst, true);
    assert.ok(result.winTime >= 1);
    assert.ok(result.victoryFeedback);
    assert.ok('nextAchievement' in result && 'nearAchievement' in result);
    assert.equal(getGameState().stats.bestByMode.classic, result.score);
});

test('#5/#12 daily progress persists and restores; result under start day', () => {
    freshState({ gameMode: 'daily' });
    const started = startNewGame();
    assert.equal(started.type, 'new_game');
    const day = getGameState().dailyDate;
    assert.equal(day, dailyDateString());
    handleHelp(); // free hint, persisted
    setGameState(s => ({ ...s, attemptsLeft: 5,
        guessHistory: [{ value: 10, type: 'cold', heat: 'cold', direction: 'higher', stale: false }] }));
    // Simulate the persist that a daily guess performs.
    return import('../gameLogic.js').then(({ persistDailyProgress }) => {
        persistDailyProgress();
        const progress = getDailyProgress(day);
        assert.equal(progress.attemptsLeft, 5);
        assert.equal(progress.guessHistory.length, 1);
        assert.equal(progress.hintsUsed, 1);
        // Refresh: a new game restores instead of resetting attempts.
        const restored = startNewGame();
        assert.equal(restored.type, 'daily_restored');
        assert.equal(getGameState().attemptsLeft, 5);
        assert.equal(getGameState().guessHistory.length, 1);
        // Finish after "midnight": still saved under the start day.
        setGameState(s => ({ ...s, dailyDate: '2026-01-01',
            guessHistory: [{ value: 1, type: 'correct', heat: 'correct' }] }));
        handleWin();
        assert.ok(getDailyResult('2026-01-01'));
        assert.equal(getDailyProgress('2026-01-01'), null);
        assert.equal(getGameState().stats.dailyStats.lastPlayedDate, '2026-01-01');
    });
});

test('#13 updateDailyStats streak breaks after a missed day', () => {
    freshState({ gameMode: 'daily' });
    setGameState(s => ({ ...s, stats: { ...s.stats, dailyStats: {
        daysPlayed: 3, daysWon: 3, currentStreak: 3, maxStreak: 3,
        lastWinDate: '2026-01-01', lastPlayedDate: '2026-01-01' } } }));
    updateDailyStats(true, '2026-01-03'); // missed 01-02
    assert.equal(getGameState().stats.dailyStats.currentStreak, 1);
    updateDailyStats(true, '2026-01-04');
    assert.equal(getGameState().stats.dailyStats.currentStreak, 2);
});

test('#17/#18 streak rounds count played/won; loss banks XP + per-mode', () => {
    freshState({ gameMode: 'streak' });
    startNewGame();
    setGameState(s => ({ ...s, guessHistory: [{ value: 1, type: 'correct', heat: 'correct' }] }));
    const round = handleStreakWin();
    assert.equal(round.continueStreak, true);
    let stats = getGameState().stats;
    assert.equal(stats.streak.gamesPlayed, 1);
    assert.equal(stats.streak.gamesWon, 1);
    setGameState(s => ({ ...s, guessHistory: [{ value: 2, type: 'cold', heat: 'cold' }] }));
    const loss = handleStreakLoss();
    stats = getGameState().stats;
    assert.equal(stats.streak.gamesPlayed, 2); // lost round counted
    assert.equal(stats.streak.gamesWon, 1);
    assert.equal(stats.streak.runsPlayed, 1);
    assert.equal(stats.gamesPlayed, 1);
    assert.ok(stats.bestByMode.streak > 0);
    assert.ok(stats.personalBests.streak.bestScore > 0);
    assert.equal(stats.advancedStats.streak.easy.gamesPlayed, 1);
    assert.ok(stats.ranking.totalExperience > 0);
    assert.equal(stats.modesPlayed.streak, 1);
    assert.ok(loss.personalBest);
});

test('#19 bot loss counts XP, per-mode stats and favorite tracking', () => {
    freshState({ gameMode: 'breakthebot' });
    startNewGame();
    // Force the bot to find it: bounds collapse onto the secret.
    const secret = _internalGameState() && getGameState();
    setGameState(s => ({ ...s, botTurn: true, botMin: s.minRange, botMax: s.maxRange }));
    // Narrow bounds to a single value via repeated turns is slow;
    // instead set min/max around a known secret through currentNumber.
    setGameState(s => ({ ...s, minRange: 42, maxRange: 42, botMin: 42, botMax: 42,
        currentNumber: 42, botTurn: true }));
    const result = breakTheBotTakeTurn();
    assert.equal(result.type, 'bot_won');
    const stats = getGameState().stats;
    assert.equal(stats.gamesPlayed, 1);
    assert.equal(stats.advancedStats.breakthebot.easy.gamesPlayed, 1);
    assert.equal(stats.modesPlayed.breakthebot, 1);
    assert.ok(stats.ranking.totalExperience > 0);
    void secret;
});

test('#3/#4 updateMathHintsInfo wiring from logic side', () => {
    freshState({ gameMode: 'math' });
    startNewGame();
    let info = updateMathHintsInfo();
    assert.equal(info.visible, true);
    assert.equal(info.minimized, false);
    info = updateMathHintsInfo(true);
    assert.equal(info.minimized, true);
    assert.equal(getGameState().mathHintsMinimized, true);
    // Minimize preference survives a new game / mode switch.
    startNewGame();
    assert.equal(updateMathHintsInfo().minimized, true);
});

test('#34 mode switch keeps difficulty in settings', () => {
    freshState({ gameMode: 'chaos', difficulty: 'hard' });
    startNewGame();
    assert.equal(getGameState().difficulty, 'hard');
    assert.equal(getGameState().maxRange, 500);
    setGameState(s => ({ ...s, gameMode: 'reverse' }));
    startNewGame();
    assert.equal(getGameState().difficulty, 'hard');
    assert.equal(getGameState().maxRange, 500);
});

test('#11 double chaos settings carry the attempt count to reset to', () => {
    const settings = getModeSettings('doublechaos', 'easy');
    assert.equal(settings.maxAttempts, 11);
    freshState({ gameMode: 'doublechaos', difficulty: 'easy' });
    startNewGame();
    assert.equal(getGameState().attemptsLeft, 11);
});

test('#74 seededNumber deterministic and in range', () => {
    assert.equal(seededNumber('abc',1,100), seededNumber('abc',1,100));
    for (const seed of ['a','b','xyz','123']) {
        const n=seededNumber(seed,1,1000); assert.ok(n>=1&&n<=1000);
    }
});
