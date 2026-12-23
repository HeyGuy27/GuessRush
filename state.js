import { deepClone } from './logic.js';

// Secure variable to store the current number, not accessible via window object
let secureCurrentNumber = null;

export function getCurrentNumber() {
    return secureCurrentNumber;
}

const _gameState = {
    // currentNumber is removed from here to prevent console cheating
    attemptsLeft: 0,
    maxAttempts: 12,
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
    streakCurrent: 0,
    streakMaxRange: 100,
    playerName: '',
    achievements: new Set(),
    chaosInterval: null,
    streak: {
        current: 0,
        max: 0,
        gamesPlayed: 0,
        gamesWon: 0,
        bestStreak: 0
    },
    stats: {
        gamesPlayed: 0,
        gamesWon: 0,
        bestScore: Infinity,
        totalAttempts: 0,
        bestByMode: {
            classic: Infinity, chaos: Infinity, math: Infinity, daily: Infinity,
            streak: Infinity, reverse: Infinity, blitz: Infinity, sudden: Infinity,
            breakthebot: Infinity, doublechaos: Infinity, practice: Infinity
        },
        dailyStats: {
            daysPlayed: 0,
            daysWon: 0,
            currentStreak: 0,
            maxStreak: 0,
            lastWinDate: null,
            lastPlayedDate: null
        },
        totalScore: 0,
        modesWon: {},
        perfectGames: 0,
        personalBests: {
            classic: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            chaos: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            math: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            daily: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            blitz: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            bot: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            breakthebot: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            doublechaos: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            streak: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            sudden: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            reverse: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 },
            practice: { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 }
        },
        advancedStats: {
            classic: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            chaos: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            math: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            blitz: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            bot: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            breakthebot: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            doublechaos: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            streak: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            sudden: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            reverse: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            daily: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            },
            practice: {
                easy: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                medium: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                hard: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 },
                chaos: { gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 }
            }
        },
        ranking: {
            currentLevel: 1,
            currentTitle: 'Novice',
            totalExperience: 0,
            levelThresholds: [0, 100, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000],
            titles: ['Novice', 'Apprentice', 'Explorer', 'Strategist', 'Mastermind', 'Virtuoso', 'Legend', 'Mythic', 'Divine', 'Transcendent']
        }
    },
    botGuesses: [],
    botWon: false,
    botInterval: null,
    startTime: null,
    botGuessedNumbers: new Set(),
    botTurn: false,
    botSkillLevel: 0,
    botMin: 0,
    botMax: 0,
    botGuessCount: 0,
    achievementsTiers: {},
    achievementsEarnedThisRound: [],
    lastRoundAchievements: [],
    blitzStarted: false,
    guessHistory: [],
    easterEggs: {
        guessTimestamps: [],
        consecutiveFirstGuessWins: 0,
        gamesPlayedWithoutHints: 0,
        lastThreeGuessesDistances: [],
        recentGuessesWithoutHints: 0,
        consecutiveFastGuesses: 0,
        lastFastGuessTime: null,
        consecutiveBoundaryGuesses: 0,
        lastBoundaryGuess: null,
        recentWinGuesses: [],
        consecutiveFarGuessesWithoutHints: 0,
        lastTriggeredEgg: null,
        hasTriggeredMetaGuess: false
    },
};

export function getGameState() {
    // Proper deep clone: Sets (achievements, botGuessedNumbers) and
    // Infinity (bestScore, unlimited attempts) survive intact.
    // Timer ids in state are plain numbers or null, so they clone safely.
    return deepClone(_gameState);
}

export function setGameState(updater) {
    if (typeof updater === 'function') {
        const newState = updater(getGameState());
        if (newState.hasOwnProperty('currentNumber')) {
            secureCurrentNumber = newState.currentNumber;
            delete newState.currentNumber;
        }
        Object.assign(_gameState, newState);
    } else if (typeof updater === 'object') {
        const newState = { ...updater };
        if (newState.hasOwnProperty('currentNumber')) {
            secureCurrentNumber = newState.currentNumber;
            delete newState.currentNumber;
        }
        Object.assign(_gameState, newState);
    }
    if (!(_gameState.achievements instanceof Set)) {
        try {
            _gameState.achievements = new Set(
                Array.isArray(_gameState.achievements)
                    ? _gameState.achievements
                    : []
            );
        } catch {
            _gameState.achievements = new Set();
        }
    }
    if (!Array.isArray(_gameState.botGuesses)) {
        _gameState.botGuesses = _gameState.botGuesses instanceof Set
            ? Array.from(_gameState.botGuesses)
            : [];
    }
    if (_gameState.botGuessedNumbers && !(_gameState.botGuessedNumbers instanceof Set)) {
        if (Array.isArray(_gameState.botGuessedNumbers)) {
            _gameState.botGuessedNumbers = new Set(_gameState.botGuessedNumbers);
        } else {
            _gameState.botGuessedNumbers = new Set([]);
        }
    }
}

export function _internalGameState() {
    return _gameState;
} 