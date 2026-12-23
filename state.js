import { deepClone, createDefaultStats, createDefaultEasterEggs } from './logic.js';

// Secure variable to store the current number, not accessible via window object
let secureCurrentNumber = null;

export function getCurrentNumber() {
    return secureCurrentNumber;
}

const _gameState = {
    // currentNumber is removed from here to prevent console cheating
    attemptsLeft: 0,
    maxAttempts: 10,
    minRange: 1,
    maxRange: 100,
    gameMode: 'classic',
    difficulty: 'easy',
    gameOver: false,
    usedHelp: false,
    hintsUsed: 0,
    chaosStarted: false,
    isTransitioning: false,
    timeLeft: null,
    chaosCountdownInterval: null,
    chaosTimeout: null,
    blitzInterval: null,
    blitzTimeout: null,
    botTimeout: null,
    botInterval: null,
    streakCurrent: 0,
    streakMaxRange: 100,
    // Cumulative Streak-run totals, banked into stats/XP at run end (#17).
    streakRunScore: 0,
    streakRunGuesses: 0,
    streakRunTime: 0,
    playerName: '',
    achievements: new Set(),
    achievementsTiers: {},
    achievementsEarnedThisRound: [],
    lastRoundAchievements: [],
    // The one stats shape (#85); statsManager.resetStats reuses it.
    stats: createDefaultStats(),
    botGuesses: [],
    botWon: false,
    startTime: null,
    botGuessedNumbers: new Set(),
    botTurn: false,
    botMin: 0,
    botMax: 0,
    botGuessCount: 0,
    blitzStarted: false,
    guessHistory: [],
    // Daily: the UTC day this game STARTED (#12) and its in-progress
    // snapshot, so a refresh or a midnight crossing keeps the day.
    dailyDate: null,
    dailyProgress: null,
    // Math hints (#3/#4/#32): info-box minimize preference survives
    // mode switches; shown hint ids never repeat within a game.
    mathHintsMinimized: false,
    mathHintsShown: [],
    currentMathHint: null,
    // Victory/game-over data computed before stats update (#2/#9/#10/#37).
    lastPersonalBest: null,
    lastVictoryFeedback: null,
    nextAchievement: null,
    nearAchievement: null,
    easterEggs: createDefaultEasterEggs()
};

export function getGameState() {
    // Proper deep clone: Sets (achievements, botGuessedNumbers) and
    // Infinity (bestScore, unlimited attempts) survive intact.
    // Timer ids in state are plain numbers or null, so they clone safely.
    return deepClone(_gameState);
}

export function setGameState(updater) {
    const partial = typeof updater === 'function' ? updater(getGameState()) : updater;
    if (partial && typeof partial === 'object') {
        const newState = { ...partial };
        if (newState.hasOwnProperty('currentNumber')) {
            secureCurrentNumber = newState.currentNumber;
            delete newState.currentNumber;
        }
        Object.assign(_gameState, newState);
    }
    if (!(_gameState.achievements instanceof Set)) {
        _gameState.achievements = new Set(
            Array.isArray(_gameState.achievements) ? _gameState.achievements : []);
    }
    if (!Array.isArray(_gameState.botGuesses)) {
        _gameState.botGuesses = _gameState.botGuesses instanceof Set
            ? Array.from(_gameState.botGuesses) : [];
    }
    if (!(_gameState.botGuessedNumbers instanceof Set)) {
        _gameState.botGuessedNumbers = new Set(
            Array.isArray(_gameState.botGuessedNumbers) ? _gameState.botGuessedNumbers : []);
    }
}

export function _internalGameState() {
    return _gameState;
}
