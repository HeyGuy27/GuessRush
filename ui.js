import { getGameState, setGameState, _internalGameState, getCurrentNumber } from './state.js';
import { modeExplanations, difficultyExplanations, getDifficultyExplanation, tierColors, tierIcons, BLITZ_TIME_SEC, CHAOS_INTERVAL_MS } from './config.js';
import { unlockAchievement, getAchievementDescription, achievementDescriptions } from './achievements.js';
import { getItem, setItem, removeItem, getDiscoveries } from './storage.js';
import { 
    handleGuess as gameLogicHandleGuess, 
    handleHelp as gameLogicHandleHelp, 
    startNewGame as gameLogicStartNewGame, 
    showDailyResultMessage as gameLogicShowDailyResultMessage,
    getGuessHistory,
    setGuessHistory,
    startChaosTimer as gameLogicStartChaosTimer,
    startDoubleChaosTimer as gameLogicStartDoubleChaosTimer,
    startBlitzTimer as gameLogicStartBlitzTimer,
    isPerfectGame,
    stopAllTimers
} from './gameLogic.js';
import { updateDifficultySettings } from './difficulty.js';
import { escapeHtml, buildAchievementsPanelList, buildDailyShareText, dailyDateString, migrateAchievementTiers, migrateAchievementName, DAILY_ATTEMPTS } from './logic.js';
import { 
    getFormattedPersonalBests, 
    getCalculatedStats, 
    getRankingProgress 
} from './statsManager.js';

export const elements = {
    modeCards: () => document.querySelectorAll('.mode-card[data-mode]'),
    difficultyButtons: () => document.querySelectorAll('.difficulty-btn[data-difficulty]'),
    difficultySelector: document.getElementById('difficultySelector'),
    attemptsLeft: document.getElementById('attemptsLeft'),
    numberRange: document.getElementById('numberRange'),
    guessInput: document.getElementById('guessInput'),
    submitGuess: document.getElementById('submitGuess'),
    helpButton: document.getElementById('helpButton'),
    feedbackMessage: document.getElementById('feedbackMessage'),
    themeLight: document.getElementById('themeLight'),
    themeDark: document.getElementById('themeDark'),
    themeNeon: document.getElementById('themeNeon'),
    themePastel: document.getElementById('themePastel'),
    achievementsList: document.getElementById('achievementsList'),
    statsDisplay: document.getElementById('statsDisplay'),
    victoryAnimation: document.getElementById('victoryAnimation'),
    chaosTimer: document.getElementById('chaosTimer'),
    timeLeft: document.getElementById('timeLeft'),
    resetAchievements: document.getElementById('resetAchievements'),
    resetStats: document.getElementById('resetStats'),
    gameArea: document.querySelector('.game-area'),
};

// ---- shared UI helpers -------------------------------------------------
export const MODE_LABELS = { classic:'Classic', chaos:'Chaos', math:'Math',
    daily:'Daily', streak:'Streak', reverse:'Reverse', blitz:'Blitz',
    sudden:'Sudden Death', breakthebot:'Break the Bot',
    doublechaos:'Double Chaos', practice:'Practice' };
export const SCORED_MODES = ['classic','chaos','math','daily','streak',
    'reverse','blitz','sudden','breakthebot','doublechaos'];
export function modeLabel(mode){ return MODE_LABELS[mode] ||
    (mode ? mode.charAt(0).toUpperCase()+mode.slice(1) : 'Classic'); }
function cap(v){ return v ? v.charAt(0).toUpperCase()+v.slice(1) : ''; }
let lastResult = null;           // actual last finished game, for sharing
let listenersInstalled = false;  // setupEventListeners runs exactly once

// ---- modal manager (#59-62): one stack, one global key handler, focus
// trap + return, Esc closes the topmost dialog. No per-open listeners,
// so nothing accumulates across games.
const modalStack = []; // {el, returnFocus, onClose}
function focusableIn(el){
    return [...el.querySelectorAll('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
        .filter(n => !n.classList.contains('hidden') && n.offsetParent !== null || n === document.activeElement);
}
export function openModalEl(el, { initialFocus=null, onClose=null }={}){
    if(!el || modalStack.some(m=>m.el===el)) { if(el) el.classList.remove('hidden'); return; }
    const returnFocus = document.activeElement;
    el.classList.remove('hidden');
    document.body.classList.add('modal-open');
    modalStack.push({ el, returnFocus, onClose });
    const target = initialFocus || focusableIn(el)[0];
    if(target) setTimeout(()=>target.focus(), 0);
}
export function closeModalEl(el, { runOnClose=true }={}){
    const idx = modalStack.findIndex(m=>m.el===el);
    const entry = idx>=0 ? modalStack.splice(idx,1)[0] : null;
    if(el) el.classList.add('hidden');
    if(!modalStack.length) document.body.classList.remove('modal-open');
    document.body.style.overflow='';
    if(entry && runOnClose && entry.onClose) { entry.onClose(); return; }
    const back = entry && entry.returnFocus;
    if(back && back.focus && document.contains(back) && !back.disabled) back.focus();
    else if(elements.guessInput && !elements.guessInput.disabled) elements.guessInput.focus();
    else { const ng=document.getElementById('newGameBtn'); if(ng) ng.focus(); }
}
function closeTopModal(){ const top=modalStack[modalStack.length-1]; if(top) closeModalEl(top.el); return !!top; }
function handleModalKeys(e){
    const top = modalStack[modalStack.length-1];
    if(!top) return false;
    if(e.key==='Escape'){ e.preventDefault(); closeModalEl(top.el); return true; }
    if(e.key==='Tab'){
        const f = focusableIn(top.el); if(!f.length) return true;
        const first=f[0], last=f[f.length-1];
        if(e.shiftKey && (document.activeElement===first || !top.el.contains(document.activeElement))){
            e.preventDefault(); last.focus();
        } else if(!e.shiftKey && (document.activeElement===last || !top.el.contains(document.activeElement))){
            e.preventDefault(); first.focus();
        }
        return true;
    }
    return false;
}
function gameInProgress(){
    const st=getGameState();
    return !st.gameOver && (st.guessHistory||[]).length>0;
}
function confirmAbandon(what){
    return !gameInProgress() ||
        confirm(`A game is in progress. ${what} will abandon it. Continue?`);
}

export function initGame() {
    loadFromLocalStorage();
    applyChallengeParams(); // #74 ?mode=&difficulty=&beat=
    setupEventListeners();
    initToastContainer();
    updateUI();
    syncModeAndDifficultyUI();
    updateModeExplanation();
    updateDifficultyExplanation();
    startNewGame();
    updateStatsDisplay();
    updateDailyCountdown();
    const banner = challengeBannerText();
    if (banner) {
        const el = document.getElementById('challengeBanner');
        if (el) { el.textContent = banner; el.classList.remove('hidden'); }
    }
}
let challengeBeat = null;
let challengeSeed = null;
function applyChallengeParams(){
    try {
        const q = new URLSearchParams(window.location.search);
        const mode = q.get('mode'), diff = q.get('difficulty');
        const beat = Number(q.get('beat'));
        if (Number.isFinite(beat) && beat > 0) challengeBeat = beat;
        const seed=q.get('seed'); if(seed) challengeSeed=seed;
        const patch = {};
        if (mode && MODE_LABELS[mode]) patch.gameMode = mode;
        if (diff && ['easy','medium','hard','chaos'].includes(diff)) patch.difficulty = diff;
        if (Object.keys(patch).length) {
            setGameState(st => ({ ...st, ...patch }));
            updateDifficultySettings();
        }
    } catch { /* malformed URL: play the default game */ }
}
function challengeBannerText(){
    const st = getGameState();
    const q = new URLSearchParams(window.location.search);
    if (!q.get('mode') && !challengeBeat) return '';
    return `🔗 Challenge: ${modeLabel(st.gameMode)} (${cap(st.difficulty)})` +
        (challengeBeat ? ` — can you beat ${challengeBeat} points?` : ' — good luck!');
}
export function challengeLink(result = lastResult){
    const st = getGameState();
    const url = new URL(window.location.href.split('#')[0]);
    url.search = '';
    url.searchParams.set('mode', (result && result.mode) || st.gameMode);
    url.searchParams.set('difficulty', (result && result.difficulty) || st.difficulty);
    if (result && result.win && result.score) url.searchParams.set('beat', String(result.score));
    url.searchParams.set('seed', challengeSeed || Math.random().toString(36).slice(2,10));
    return url.toString();
}

/**
 * Initialize the permanent toast container for Easter Egg notifications
 */
function initToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        container.setAttribute('role', 'region');
        container.setAttribute('aria-live', 'polite');
        container.setAttribute('aria-label', 'Easter Egg Messages');
        document.body.appendChild(container);
    }
}

function loadFromLocalStorage() { 
    const savedStats = getItem('guessRushStats'); 
    const savedAchievementsTiers = getItem('guessRushAchievementsTiers');
    const savedAchievements = getItem('guessRushAchievements');
    const savedTheme = getItem('guessRushTheme');
    const savedEasterEggs = getItem('guessRushEasterEggs');

    if (savedStats) {
        // Revive legacy saves where JSON turned Infinity into null,
        // and fill in modes added later so stats never become NaN.
        const modes = ['classic','chaos','math','daily','streak','reverse','blitz',
            'sudden','breakthebot','doublechaos','practice'];
        if (savedStats.bestScore === null) savedStats.bestScore = Infinity;
        savedStats.bestByMode = savedStats.bestByMode || {};
        savedStats.personalBests = savedStats.personalBests || {};
        savedStats.advancedStats = savedStats.advancedStats || {};
        for (const mode of modes) {
            if (savedStats.bestByMode[mode] == null) savedStats.bestByMode[mode] = Infinity;
            const bests = savedStats.personalBests[mode] ||
                { bestScore: Infinity, bestTime: Infinity, bestEfficiency: 0 };
            if (bests.bestScore === null) bests.bestScore = Infinity;
            if (bests.bestTime === null) bests.bestTime = Infinity;
            savedStats.personalBests[mode] = bests;
            if (!savedStats.advancedStats[mode]) {
                const empty = () => ({ gamesPlayed: 0, gamesWon: 0, totalTime: 0, totalAttempts: 0, totalScore: 0 });
                savedStats.advancedStats[mode] =
                    { easy: empty(), medium: empty(), hard: empty(), chaos: empty() };
            }
        }
        savedStats.dailyStats = {
            daysPlayed: 0, daysWon: 0, currentStreak: 0, maxStreak: 0,
            lastWinDate: null, lastPlayedDate: null,
            ...(savedStats.dailyStats || {})
        };
        setGameState(state => ({ ...state, stats: savedStats }));
    }
    if (savedAchievementsTiers) {
        setGameState(state => ({ ...state, achievementsTiers: migrateAchievementTiers(savedAchievementsTiers) }));
    }
    if (savedAchievements) {
        setGameState(state => ({ ...state, achievements: new Set(savedAchievements.map(migrateAchievementName)) }));
    }
    if (savedEasterEggs) {
        setGameState(state => ({ ...state, easterEggs: savedEasterEggs }));
    }
    if (savedTheme) {
        document.documentElement.setAttribute('data-theme', savedTheme);
        updateThemeButtons(savedTheme);
    } else {
        const firstTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', firstTheme);
        updateThemeButtons(firstTheme);
    }
}

export function saveToLocalStorage() {
    const state = getGameState();
    setItem('guessRushStats', state.stats);
    setItem('guessRushAchievementsTiers', state.achievementsTiers || {});
    setItem('guessRushAchievements', Array.from(state.achievements || []));
    if (state.easterEggs) {
        setItem('guessRushEasterEggs', state.easterEggs);
    }
}

export function setupEventListeners() {
    if (listenersInstalled) return; // #61: never accumulate listeners
    listenersInstalled = true;
    elements.modeCards().forEach(card =>
        card.addEventListener('click', () => handleGameModeChange(card.dataset.mode)));
    elements.difficultyButtons().forEach(btn =>
        btn.addEventListener('click', () => handleDifficultyChange(btn.dataset.difficulty)));
    setupHelpAndSettings();
    elements.submitGuess.addEventListener('click', handleGuess);
    elements.helpButton.addEventListener('click', handleHelp);
    elements.themeLight.addEventListener('click', () => setTheme('light'));
    elements.themeDark.addEventListener('click', () => setTheme('dark'));
    elements.themeNeon.addEventListener('click', () => setTheme('neon'));
    elements.themePastel.addEventListener('click', () => setTheme('pastel'));
    elements.resetAchievements.addEventListener('click', handleResetAchievements);
    elements.resetStats.addEventListener('click', handleResetStats);
    elements.guessInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleGuess();
    });
    elements.guessInput.addEventListener('input', () => setGuessError(''));
    // Permanent New Game (#45) + challenge link (#74)
    const newGameBtn = document.getElementById('newGameBtn');
    if (newGameBtn) newGameBtn.addEventListener('click', () => {
        if (!confirmAbandon('Starting a new game')) return;
        closeTopModal();
        startNewGame();
        if (elements.guessInput && !elements.guessInput.disabled) elements.guessInput.focus();
    });
    const challengeBtn = document.getElementById('challengeFriendBtn');
    if (challengeBtn) challengeBtn.addEventListener('click', () => copyChallengeLink());
    // Math hints minimize (#4): toggle, works only inside Math mode box
    const minBtn = document.getElementById('minimizeMathHints');
    if (minBtn) minBtn.addEventListener('click', () => {
        const box = document.getElementById('mathHintsInfo');
        if (!box) return;
        const minimized = box.classList.toggle('minimized');
        minBtn.textContent = minimized ? '+' : '−';
        minBtn.setAttribute('aria-expanded', String(!minimized));
        minBtn.setAttribute('aria-label', minimized ? 'Show math hints' : 'Hide math hints');
        minBtn.title = minimized ? 'Show hints' : 'Hide hints';
    });
    const openPanelBtn = document.getElementById('openAchievementsPanel');
    const closePanelBtn = document.getElementById('closeAchievementsPanel');
    const panelModal = document.getElementById('achievementsPanelModal');
    if (openPanelBtn && closePanelBtn && panelModal) {
        openPanelBtn.addEventListener('click', () => {
            renderAchievementsPanel();
            openModalEl(panelModal, { initialFocus: closePanelBtn });
        });
        closePanelBtn.addEventListener('click', () => closeModalEl(panelModal));
        panelModal.addEventListener('click', (e) => { if (e.target === panelModal) closeModalEl(panelModal); });
    }
    const openPersonalStatsBtn = document.getElementById('openPersonalStats');
    const closePersonalStatsBtn = document.getElementById('closePersonalStats');
    const personalStatsModal = document.getElementById('personalStatsModal');
    if (openPersonalStatsBtn && closePersonalStatsBtn && personalStatsModal) {
        openPersonalStatsBtn.addEventListener('click', () => {
            renderPersonalStats();
            openModalEl(personalStatsModal, { initialFocus: closePersonalStatsBtn });
        });
        closePersonalStatsBtn.addEventListener('click', () => closeModalEl(personalStatsModal));
        personalStatsModal.addEventListener('click', (e) => { if (e.target === personalStatsModal) closeModalEl(personalStatsModal); });
    }
    // Timer modes: gameLogic used to call window.updateUI (#92 removed).
    // UI now listens for an event AND polls timeLeft changes itself, so
    // countdowns keep rendering with no globals and no logic change.
    window.addEventListener('guessrush:update-ui', () => updateUI());
    let lastTimeLeft = undefined, lastMode = '';
    setInterval(() => {
        const st = getGameState();
        if (['blitz','chaos','doublechaos'].includes(st.gameMode) &&
            (st.timeLeft !== lastTimeLeft || st.gameMode !== lastMode)) {
            lastTimeLeft = st.timeLeft; lastMode = st.gameMode; updateUI();
        }
        updateDailyCountdown();
    }, 500);
    document.addEventListener('keydown', (e) => {
        if (handleModalKeys(e)) return; // Esc/Tab inside any dialog (#59/60)
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target;
        const typing = target && (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' ||
            target.isContentEditable);
        if (e.key === 'Escape') {
            if (elements.guessInput && !elements.guessInput.disabled) {
                elements.guessInput.value = '';
                setGuessError('');
                elements.guessInput.focus();
            }
            return;
        }
        if (typing && !(target.id === 'guessInput' && ['?', 'h', 'H', 't', 'T'].includes(e.key))) return;
        const themes = ['light', 'dark', 'neon', 'pastel'];
        if (e.key >= '1' && e.key <= '4') {
            setTheme(themes[Number(e.key) - 1]);
        } else if (e.key === '?') {
            openModal('helpModal');
        } else if (e.key === 'h' || e.key === 'H') {
            handleHelp();
        } else if (e.key === 't' || e.key === 'T') {
            const current = document.documentElement.getAttribute('data-theme') || 'light';
            setTheme(themes[(themes.indexOf(current) + 1) % themes.length]);
        }
    });
}
export function setGuessError(message){
    const err = document.getElementById('guessError');
    if (elements.guessInput) elements.guessInput.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (err) { err.textContent = message || ''; err.classList.toggle('hidden', !message); }
}
function toastStack(){
    let c = document.getElementById('achievement-notifications');
    if (!c) {
        c = document.createElement('div');
        c.id = 'achievement-notifications';
        c.className = 'toast-stack';
        c.setAttribute('role', 'status');
        c.setAttribute('aria-live', 'polite');
        document.body.appendChild(c);
    }
    return c;
}
export function updateDailyCountdown(){
    // #57: Daily resets at midnight UTC; show countdown + that moment
    // in the player's local time.
    const now = new Date();
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const ms = Math.max(0, next - now.getTime());
    const h = Math.floor(ms/3600000), m = Math.floor(ms%3600000/60000), sec = Math.floor(ms%60000/1000);
    const countdown = `${h}h ${String(m).padStart(2,'0')}m ${String(sec).padStart(2,'0')}s`;
    const local = new Date(next).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });
    for (const id of ['dailyCountdown','dailyCountdownModal']) {
        const el=document.getElementById(id); if(el) el.textContent=countdown;
    }
    for (const id of ['dailyResetLocal','dailyResetLocalModal']) {
        const el=document.getElementById(id); if(el) el.textContent=local;
    }
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) openModalEl(modal);
}
function closeHelpAndSettings() {
    for (const id of ['helpModal', 'settingsModal']) {
        const modal = document.getElementById(id);
        if (modal && !modal.classList.contains('hidden')) closeModalEl(modal);
    }
}
function setupHelpAndSettings() {
    const on = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', fn);
    };
    on('openHelp', () => openModal('helpModal'));
    on('closeHelp', closeHelpAndSettings);
    on('openSettings', () => openModal('settingsModal'));
    on('closeSettings', closeHelpAndSettings);
    on('changeNameSettings', () => {
        closeHelpAndSettings();
        showPlayerNameModal(false);
    });
    for (const id of ['helpModal', 'settingsModal']) {
        const modal = document.getElementById(id);
        if (modal) modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModalEl(modal);
        });
    }
}

/** Reflect state.mode/difficulty on the cards/buttons + visibility. */
export function syncModeAndDifficultyUI() {
    const state = getGameState();
    elements.modeCards().forEach(card => {
        const active = card.dataset.mode === state.gameMode;
        card.classList.toggle('active', active);
        card.setAttribute('aria-pressed', String(active));
    });
    elements.difficultyButtons().forEach(btn => {
        const active = btn.dataset.difficulty === state.difficulty;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    });
    // Difficulty has no effect in Daily (fixed for everyone) or Streak.
    const hideDiff = state.gameMode === 'daily' || state.gameMode === 'streak';
    if (elements.difficultySelector) elements.difficultySelector.classList.toggle('hidden', hideDiff);
    const diffExp = document.getElementById('difficultyExplanation');
    if (diffExp && hideDiff) diffExp.classList.add('hidden');
}

export function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    setItem('guessRushTheme', theme);
    updateThemeButtons(theme);
    updateStatsDisplay();
}

function updateThemeButtons(activeTheme) {
    // #44/#64: emphasis class + aria-pressed on the active theme only.
    for (const theme of ['light','dark','neon','pastel']) {
        const btn = document.getElementById('theme' + cap(theme));
        if (!btn) continue;
        const active = theme === activeTheme;
        btn.classList.toggle('active', active);
        btn.classList.toggle('theme-btn--active', active);
        btn.setAttribute('aria-pressed', String(active));
    }
}

function handleGameModeChange(mode) {
    if (!mode || mode === getGameState().gameMode) { syncModeAndDifficultyUI(); return; }
    // #34: confirm abandoning a game in progress; difficulty is kept
    // in state untouched (Daily/Streak merely hide its selector).
    if (!confirmAbandon(`Switching to ${modeLabel(mode)}`)) { syncModeAndDifficultyUI(); return; }
    setGameState(state => ({ ...state, gameMode: mode }));
    stopAllTimers();
    updateDifficultySettings();
    startNewGameWithTransition();
    updateModeExplanation(); 
    updateDifficultyExplanation();
    updateBodyModeClass();
    updateStatsDisplay();
}

function handleDifficultyChange(difficulty) {
    if (!difficulty || difficulty === getGameState().difficulty) { syncModeAndDifficultyUI(); return; }
    if (!confirmAbandon(`Switching difficulty to ${cap(difficulty)}`)) { syncModeAndDifficultyUI(); return; }
    setGameState(state => ({ ...state, difficulty }));
    updateDifficultySettings();
    startNewGameWithTransition();
    updateDifficultyExplanation();
    updateStatsDisplay();
}

function startNewGameWithTransition() {
    if (elements.gameArea) {
        elements.gameArea.classList.add('transitioning');
        
        setTimeout(() => {
            elements.gameArea.classList.remove('transitioning');
            elements.gameArea.classList.add('loading');
            
            startNewGame();
            
            setTimeout(() => {
                elements.gameArea.classList.remove('loading');
                elements.gameArea.classList.add('transitioning-in');
                
                setTimeout(() => {
                    elements.gameArea.classList.remove('transitioning-in');
                }, 500);
            }, 200);
        }, 300);
    } else {
        startNewGame();
    }
}

export function updateUI() {
    const state = getGameState();
    let showCircle = false;
    let timeLeft = null;
    let totalTime = null;
    if (state.gameMode === 'blitz') {
        showCircle = true;
        totalTime = BLITZ_TIME_SEC;
        timeLeft = typeof state.timeLeft === 'number' ? state.timeLeft : totalTime;
    } else if (state.gameMode === 'chaos' || state.gameMode === 'doublechaos') {
        showCircle = true;
        totalTime = 15;
        timeLeft = typeof state.timeLeft === 'number' ? state.timeLeft : totalTime;
    }
    if (showCircle) {
        updateTimerCircle(timeLeft, totalTime);
    } else {
        updateTimerCircle(null, null);
    }
    const attemptsLine = document.getElementById('attemptsLine');
    if (state.gameMode === 'practice' || state.gameMode === 'breakthebot') {
        if (attemptsLine) attemptsLine.classList.add('hidden');
    } else {
        if (attemptsLine) attemptsLine.classList.remove('hidden');
        if (elements.attemptsLeft) {
            if (state.gameMode === 'sudden') {
                elements.attemptsLeft.textContent = '1 attempt';
            } else {
                elements.attemptsLeft.textContent = state.attemptsLeft;
            }
        }
    }
    if (elements.numberRange) {
        elements.numberRange.textContent = `${state.minRange}-${state.maxRange}`;
    }
    updateDailyChallengeInfo();
    updateMathHintsInfo();
    updateRangeBar();
    syncModeAndDifficultyUI();
    updateStatsDisplay();
    const streakProgressContainer = document.getElementById('streakProgressContainer');
    const streakProgressLabel = document.getElementById('streakProgressLabel');
    const streakProgressFill = document.getElementById('streakProgressFill');
    if (state.gameMode === 'streak') {
        if (streakProgressContainer) streakProgressContainer.classList.remove('hidden');
        const current = state.streakCurrent || 0;
        const max = 12;
        if (streakProgressLabel) streakProgressLabel.textContent = `Streak round ${Math.min(current + 1, max)} of ${max} — ${current} won, win to advance`;
        if (streakProgressFill) streakProgressFill.style.setProperty('--streak-fill', `${(current / max) * 100}%`);
    } else {
        if (streakProgressContainer) streakProgressContainer.classList.add('hidden');
    }
    updatePlayerProfile();
    if (elements.guessInput) {
        elements.guessInput.min = state.minRange;
        elements.guessInput.max = state.maxRange;
    }
}

export function possibleRange(){
    const st = getGameState();
    let lo = st.minRange, hi = st.maxRange;
    // Chaos secrets move, so past directions no longer bound the secret.
    if (st.gameMode === 'chaos' || st.gameMode === 'doublechaos') return { lo, hi, moving:true };
    for (const g of st.guessHistory || []) {
        if (g.direction === 'higher') lo = Math.max(lo, g.value + 1);
        else if (g.direction === 'lower') hi = Math.min(hi, g.value - 1);
        else if (g.heat === 'correct' || g.type === 'correct') { lo = hi = g.value; }
    }
    if (lo > hi) { lo = st.minRange; hi = st.maxRange; }
    return { lo, hi, moving:false };
}
export function updateRangeBar(){
    const st = getGameState();
    const bar = document.getElementById('rangeBar');
    if (!bar) return;
    const { lo, hi, moving } = possibleRange();
    const span = Math.max(1, st.maxRange - st.minRange);
    const left = ((lo - st.minRange) / span) * 100;
    const width = Math.max(1.5, ((hi - lo) / span) * 100);
    const fill = document.getElementById('rangeBarFill');
    if (fill) {
        fill.style.setProperty('--range-left', `${left}%`);
        fill.style.setProperty('--range-width', `${width}%`);
    }
    const lowEl=document.getElementById('rangeBarLow'), highEl=document.getElementById('rangeBarHigh');
    if (lowEl) lowEl.textContent = st.minRange;
    if (highEl) highEl.textContent = st.maxRange;
    const text = moving
        ? `Range: ${st.minRange}–${st.maxRange} (secret moves — range does not narrow)`
        : `Possible range: ${lo}–${hi}`;
    const textEl=document.getElementById('rangeBarText');
    if (textEl) textEl.textContent = text;
    bar.setAttribute('aria-label', text);
    bar.classList.toggle('range-bar--narrowed', !moving && (lo>st.minRange || hi<st.maxRange));
}

export function updateStatsDisplay() {
    const state = getGameState();
    const statsDisplay = elements.statsDisplay;
    if (!statsDisplay) return;

    function showScore(val) { return !val || val === Infinity ? 0 : val; }

    const html = `
        <div class="stats-grid">
            <div class="stat-item">
                <div class="stat-label">Games Played</div>
                <div class="stat-value">${state.stats.gamesPlayed || 0}</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Games Won</div>
                <div class="stat-value">${state.stats.gamesWon || 0}</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Win Rate</div>
                <div class="stat-value">${state.stats.gamesPlayed ? Math.round((state.stats.gamesWon / state.stats.gamesPlayed) * 100) : 0}%</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Best Score</div>
                <div class="stat-value">${showScore(state.stats.bestScore)}</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Total Score</div>
                <div class="stat-value">${state.stats.totalScore || 0}</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Perfect Games</div>
                <div class="stat-value">${state.stats.perfectGames || 0} ⭐</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Total Attempts</div>
                <div class="stat-value">${state.stats.totalAttempts || 0}</div>
            </div>
            <div class="stat-item">
                <div class="stat-label">Average Win Time</div>
                <div class="stat-value">${state.stats.avgWinTime ? Math.round(state.stats.avgWinTime) : 0}s</div>
            </div>
        </div>
    `;
    statsDisplay.innerHTML = html;
}

export function updateAchievementsDisplay() {
    const state = getGameState();
    const achievementsList = elements.achievementsList;
    if (!achievementsList) return;
    // Show every achievement ever earned, not only this round's: a new
    // round clears achievementsEarnedThisRound, and the panel used to
    // claim "none earned" right after the player unlocked some.
    const earned = buildAchievementsPanelList(
        state.achievementsTiers, state.achievementsEarnedThisRound);
    achievementsList.innerHTML = '';
    const section = document.getElementById('achievementsSection');
    if (earned.length === 0) {
        achievementsList.innerHTML = '';
        if (section) section.classList.add('hidden'); // #39 no empty bar
        return;
    }
    if (section) section.classList.remove('hidden');
    const newCount = earned.filter(a => a.isNew).length;
    achievementsList.innerHTML = `<div class="achievements-summary">${earned.length} unlocked${newCount ? ` · ${newCount} new this round` : ''}</div>`;
    for (const { name, tier, isNew } of earned) {
        const icon = tierIcons[tier] || '';
        const color = tierColors[tier] || '#fff';
        const desc = getAchievementDescription(name, tier);
        let bgColor = 'rgba(255,255,255,0.08)';
        if (tier === 'bronze') bgColor = 'rgba(205,127,50,0.13)';
        else if (tier === 'silver') bgColor = 'rgba(176,176,176,0.13)';
        else if (tier === 'gold') bgColor = 'rgba(255,215,0,0.13)';
        else if (tier === 'platinum') bgColor = 'rgba(0,230,230,0.13)';
        achievementsList.innerHTML += `<div class="achievement-earned achievement-earned--${tier || 'none'}" data-tier="${tier || ''}"><span class="ach-icon">${icon}</span> <b>${escapeHtml(name)}</b> <span class="tier-label tier-label--${tier || 'none'}">${tier ? cap(tier) : ''}</span>${isNew ? ' <span class="ach-new-badge">NEW</span>' : ''}<br><span class="ach-desc">${escapeHtml(desc)}</span></div>`;
    }
}

export function displayFeedbackMessage(message, type) {
    const feedbackElement = elements.feedbackMessage;
    if (!feedbackElement) return;
    feedbackElement.innerHTML = message;
    feedbackElement.parentElement.className = 'feedback-area' + (message ? '' : ' is-empty');
    
    feedbackElement.parentElement.classList.add(`feedback-${type}`);
    feedbackElement.parentElement.classList.add('bounce');
    
    setTimeout(() => {
        feedbackElement.parentElement.classList.remove('bounce');
    }, 1000);
}

export function showAchievementNotification(achievement, tier = null) {
    // #16: every toast type appends to ONE flex-column stack above the
    // modals, so unlocks/easter-eggs/meta never overlap each other.
    const container = toastStack();
    const notification = document.createElement('div');
    notification.className = 'achievement-notification toast-stacked';
    const icon = tier ? tierIcons[tier] : '🏆';
    const tierText = tier ? ` (${cap(tier)})` : '';
    notification.innerHTML = `
        <div class="ach-notif-row">
            <span class="ach-notif-icon">${icon}</span>
            <div class="ach-notif-body">
                <div class="ach-notif-title">🏆 Achievement unlocked: ${escapeHtml(achievement)}${tierText}</div>
                <div class="ach-notif-desc">${escapeHtml(getAchievementDescription(achievement, tier))}</div>
            </div>
            <button type="button" class="ach-notif-close" aria-label="Dismiss achievement notification">×</button>
        </div>`;
    container.appendChild(notification);
    notification.classList.add('bounce');
    const dismiss = () => notification.remove();
    notification.querySelector('.ach-notif-close').addEventListener('click', dismiss);
    setTimeout(dismiss, 8000);
}

export function showEasterEgg(message) {
    if (!message) return;
    const container = document.getElementById('toast-container') || toastStack();
    const toast = document.createElement('div');
    toast.className = 'easter-egg-toast toast-stacked';
    const messageSpan = document.createElement('span');
    messageSpan.className = 'toast-message';
    messageSpan.textContent = message;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'toast-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Close notification');
    closeBtn.setAttribute('type', 'button');
    toast.append(messageSpan, closeBtn);
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('toast-visible'));
    let timer = setTimeout(removeToast, 4000);
    function removeToast() {
        clearTimeout(timer);
        toast.classList.add('toast-leaving');
        setTimeout(() => toast.remove(), 300);
    }
    closeBtn.addEventListener('click', removeToast);
}

export const displayEasterEgg = showEasterEgg;

/**
 * Show a meta-achievement notification with premium styling
 * @param {string} title - Achievement title
 * @param {string} message - Achievement message
 * @param {boolean} isGrand - Whether this is a grand achievement (triggers confetti)
 */
export function showMetaAchievement(title, message, isGrand = false) {
    const notification = document.createElement('div');
    notification.className = 'meta-achievement-notification toast-stacked' +
        (isGrand ? ' grand-achievement' : '');
    notification.innerHTML = `
        <div class="ach-notif-row">
            <span class="meta-notif-icon">👑</span>
            <div class="ach-notif-body">
                <div class="meta-notif-title">${escapeHtml(title)}</div>
                <div class="ach-notif-desc">${escapeHtml(message)}</div>
            </div>
        </div>`;
    toastStack().appendChild(notification);
    if (isGrand) {
        triggerConfetti();
        const flash = document.createElement('div');
        flash.className = 'grand-flash';
        document.body.appendChild(flash);
        setTimeout(() => flash.remove(), 500);
    }
    notification.classList.add('bounce');
    setTimeout(() => {
        notification.classList.add('toast-leaving');
        setTimeout(() => notification.remove(), 400);
    }, 5000);
}

export function triggerConfetti() {
    if (typeof confetti !== 'undefined') {
        confetti({
            particleCount: 100,
            spread: 70,
            origin: { y: 0.6 }
        });
    } else {
        createFallbackConfetti();
    }
}

export function createFallbackConfetti() {
    const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff'];
    const confettiCount = 50;
    
    for (let i = 0; i < confettiCount; i++) {
        const confetti = document.createElement('div');
        confetti.style.position = 'fixed';
        confetti.style.width = '10px';
        confetti.style.height = '10px';
        confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
        confetti.style.left = Math.random() * window.innerWidth + 'px';
        confetti.style.top = '-10px';
        confetti.style.pointerEvents = 'none';
        confetti.style.zIndex = '9999';
        confetti.style.borderRadius = '50%';
        
        document.body.appendChild(confetti);
        
        const animation = confetti.animate([
            { transform: 'translateY(0px) rotate(0deg)', opacity: 1 },
            { transform: `translateY(${window.innerHeight + 100}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }
        ], {
            duration: 3000 + Math.random() * 2000,
            easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)'
        });
        
        animation.onfinish = () => {
            if (confetti.parentNode) {
                confetti.parentNode.removeChild(confetti);
            }
        };
    }
}

export function showVictoryAnimation() {
    const victoryElement = elements.victoryAnimation;
    victoryElement.classList.remove('hidden');
    victoryElement.innerHTML = '🎉 You Win! 🎉';
    
    victoryElement.classList.add('victory-animation--play');
    
    triggerConfetti();

    setTimeout(() => {
        victoryElement.classList.add('hidden');
    }, 3000);
}

function historyItemHtml(item, prefix=''){
    const heat = item.heat || item.type || 'neutral';
    const dir = item.direction === 'higher' ? '⬆️ higher'
        : item.direction === 'lower' ? '⬇️ lower' : '';
    const label = `${prefix}${item.value}, ${heat}${dir ? ', try ' + item.direction : ''}`;
    return `<span class="guess-item heat-${heat}" role="listitem" aria-label="${label}" title="${label}">` +
        `<span class="guess-value">${item.value}</span> ` +
        `<span class="guess-heat-label">${heat}</span>` +
        (dir ? ` <span class="guess-direction">${dir}</span>` : '') + `</span>`;
}
export function updateGuessHistoryDisplay() {
    const historyDiv = document.getElementById('guessHistory');
    if (!historyDiv) return;
    const history = getGuessHistory();
    historyDiv.classList.toggle('hidden', history.length === 0);
    historyDiv.innerHTML = history.map(item => historyItemHtml(item)).join('');
    updateRangeBar();
}
export function updateBotGuessHistoryDisplay() {
    const historyDiv = document.getElementById('botGuessHistory');
    if (!historyDiv) return;
    const state = getGameState();
    const bot = state.botGuesses || [];
    historyDiv.classList.toggle('hidden', bot.length === 0);
    historyDiv.innerHTML = bot.length
        ? `<span class="bot-history-label">Bot:</span>` + bot.map(i => historyItemHtml(i, 'Bot ')).join('')
        : '';
}

export function updateModeExplanation() {
    const state = getGameState();
    const explanation = modeExplanations[state.gameMode] || "";
    const el = document.getElementById('modeExplanation');
    if (el) {
        el.textContent = explanation;
        el.classList.toggle('hidden', !explanation);
    }
}

export function updateDifficultyExplanation() {
    const state = getGameState();
    const explanation = getDifficultyExplanation(state.difficulty, state.gameMode);
    const el = document.getElementById('difficultyExplanation');
    const hideDiff = state.gameMode === 'daily' || state.gameMode === 'streak';
    if (el) {
        el.textContent = explanation;
        el.classList.toggle('hidden', !explanation || hideDiff);
    }
}

export function updateBodyModeClass() {
    const state = getGameState();
    document.body.setAttribute('data-mode', state.gameMode);
}

export function updateDailyChallengeInfo() {
    const state = getGameState();
    const infoBox = document.getElementById('dailyChallengeInfo');
    if (!infoBox) return;
    if (state.gameMode === 'daily') {
        infoBox.classList.remove('hidden');
    } else {
        infoBox.classList.add('hidden');
    }
}

export function updateMathHintsInfo() {
    const state = getGameState();
    const infoBox = document.getElementById('mathHintsInfo');
    if (!infoBox) return;
    if (state.gameMode === 'math') {
        infoBox.classList.remove('hidden');
    } else {
        infoBox.classList.add('hidden');
    }
}

export function showPlayerNameModal(initial = false) {
    const modal = document.getElementById('playerNameModal');
    const input = document.getElementById('playerNameInputModal');
    const saveBtn = document.getElementById('savePlayerNameBtn');
    const skipBtn = document.getElementById('skipPlayerNameBtn');
    if (!modal || !input || !saveBtn) return;
    input.value = getItem('guessRushPlayerName') || '';
    if (skipBtn) skipBtn.onclick = () => {
        setItem('guessRushNameSkipped', true);
        closeModalEl(modal);
    };
    saveBtn.onclick = () => {
        const name = input.value.trim();
        if (name) {
            setItem('guessRushPlayerName', name);
            updatePlayerNameDisplay();
            updateStatsDisplay();
            updatePlayerProfile();
        }
        closeModalEl(modal);
        if (name && initial) showWelcomeBack(name, true);
    };
    input.onkeypress = (e) => { if (e.key === 'Enter') saveBtn.click(); };
    openModalEl(modal, { initialFocus: input });
}

export function updatePlayerNameDisplay() {
    const name = getItem('guessRushPlayerName') || '';
    const el = document.getElementById('playerNameDisplay');
    if (!el) return;
    el.classList.toggle('hidden', !name);
    if (!name) { el.innerHTML = ''; return; }
    el.innerHTML = `👤 <b>${escapeHtml(name)}</b> <button id="changePlayerNameBtn" class="change-name-btn" title="Change name" aria-label="Change name">✏️</button>`;
    const btn = document.getElementById('changePlayerNameBtn');
    if (btn) btn.onclick = () => showPlayerNameModal(false);
}

export function showWelcomeBack(name, first = false) {
    if (!name) return;
    const msg = document.createElement('div');
    msg.className = 'welcome-back-toast toast-stacked';
    msg.textContent = first ? `Welcome, ${name}!` : `Welcome back, ${name}!`;
    toastStack().appendChild(msg);
    setTimeout(() => msg.remove(), 2200);
}

/**
 * Render the Discoveries tab content
 * @returns {string} HTML string for discoveries
 */
export function renderDiscoveries() {
    const discoveries = getDiscoveries();
    const discoveredIds = discoveries.map(d => typeof d === 'string' ? d : d.id);
    
    // All Easter Egg definitions
    const allEasterEggs = [
        { id: 'beginners_luck', message: "Beginner's luck… or are you a genius in disguise? 🎓🕵️", icon: '🎓' },
        { id: 'calculated', message: "Calculated… maybe. 🤔📐", icon: '🤔' },
        { id: 'stop_showing_off', message: "Stop showing off. We get it. 😎", icon: '😎' },
        { id: 'no_hints_master', message: "You either know what you're doing... or you're way too proud. 😏", icon: '😏' },
        { id: 'witchcraft', message: "Is this… luck or witchcraft? 🔮", icon: '🔮' },
        { id: 'just_vibes', message: "No logic. No plan. Just vibes. ✨", icon: '✨' },
        { id: 'spray_pray', message: "Spray and pray, huh? 💥🎯", icon: '💥' },
        { id: 'qa_engineer', message: "Testing the boundaries? You'd make a great QA engineer. ⌨️", icon: '⌨️' },
        { id: 'emotional_hotcold', message: "You're playing emotional hot/cold. 😵‍💫", icon: '😵‍💫' },
        { id: 'colder_ex', message: "Colder than your ex! 🧊💔", icon: '🧊' },
        { id: 'meta_guess', message: "Guessing the number of your own guess? That's deep. 🌀", icon: '🌀' }
    ];
    
    const discoveredCount = discoveredIds.length;
    const totalCount = allEasterEggs.length;
    const progressPercentage = Math.round((discoveredCount / totalCount) * 100);
    
    // Check meta-achievement milestones
    const milestones = getItem('guessRush_milestones') || {};
    const rabbitHoleUnlocked = milestones.rabbitHole || false;
    const architectUnlocked = milestones.architectOfSecrets || false;
    
    // Find discovery dates
    const getDiscoveryDate = (eggId) => {
        const discovery = discoveries.find(d => (typeof d === 'string' ? d : d.id) === eggId);
        if (!discovery) return null;
        if (typeof discovery === 'string') return null; // Legacy format
        return discovery.discoveredAt ? new Date(discovery.discoveredAt).toLocaleDateString() : null;
    };
    
    const discoveriesHTML = `
        <div class="discoveries-header">
            <div class="global-progress-section">
                <div class="global-progress-title">🎯 Global Progress</div>
                <div class="global-progress-goals">
                    <div class="global-progress-goal ${rabbitHoleUnlocked ? 'unlocked' : 'locked'}">
                        <div class="goal-icon">${rabbitHoleUnlocked ? '🏆' : '🔒'}</div>
                        <div class="goal-text">
                            <div class="goal-title">The Rabbit Hole</div>
                            <div class="goal-description">Discover your first Easter Egg</div>
                        </div>
                        ${rabbitHoleUnlocked ? '<div class="goal-status">✅ Unlocked</div>' : ''}
                    </div>
                    <div class="global-progress-goal ${architectUnlocked ? 'unlocked' : 'locked'}">
                        <div class="goal-icon">${architectUnlocked ? '👑' : '🔒'}</div>
                        <div class="goal-text">
                            <div class="goal-title">The Architect of Secrets</div>
                            <div class="goal-description">Discover all 11 Easter Eggs</div>
                        </div>
                        ${architectUnlocked ? '<div class="goal-status">✅ Unlocked</div>' : ''}
                    </div>
                </div>
            </div>
            <div class="discoveries-progress">
                <div class="discoveries-progress-text">${discoveredCount} / ${totalCount} Discoveries Found</div>
                <div class="discoveries-progress-bar">
                    <div class="discoveries-progress-fill" style="--fill:${progressPercentage}%"></div>
                </div>
            </div>
        </div>
        <div class="discoveries-grid">
            ${allEasterEggs.map(egg => {
                const isDiscovered = discoveredIds.includes(egg.id);
                const discoveryDate = getDiscoveryDate(egg.id);
                
                if (isDiscovered) {
                    return `
                        <div class="discovery-card unlocked" data-egg-id="${egg.id}">
                            <div class="discovery-icon">${egg.icon}</div>
                            <div class="discovery-message">${egg.message}</div>
                            ${discoveryDate ? `<div class="discovery-date">First found: ${discoveryDate}</div>` : ''}
                        </div>
                    `;
                } else {
                    return `
                        <div class="discovery-card locked" data-egg-id="${egg.id}">
                            <div class="discovery-lock-icon">🔒</div>
                            <div class="discovery-unknown">Unknown Discovery</div>
                            <div class="discovery-placeholder">???</div>
                        </div>
                    `;
                }
            }).join('')}
        </div>
    `;
    
    return discoveriesHTML;
}

export function favoriteMode(){
    // #23: most-played mode from advancedStats (modesWon measured wins,
    // so a mode you play constantly but lose never showed as favorite).
    const adv = getGameState().stats.advancedStats || {};
    let best = null, bestCount = 0;
    for (const mode of SCORED_MODES.concat('practice')) {
        const played = Object.values(adv[mode] || {})
            .reduce((sum, d) => sum + (d.gamesPlayed || 0), 0);
        if (played > bestCount) { bestCount = played; best = mode; }
    }
    return best ? { mode: best, games: bestCount } : null;
}

export function renderPersonalStats() {
    const state = getGameState();
    const content = document.getElementById('personalStatsContent');
    if (!content) return;

    function showScore(val) { return !val || val === Infinity ? 0 : val; }

    const personalBests = getFormattedPersonalBests();
    const rankingProgress = getRankingProgress();
    const currentMode = state.gameMode;
    const currentDifficulty = state.difficulty;
    const currentModeStats = getCalculatedStats(currentMode, currentDifficulty);

    const winRate = state.stats.gamesPlayed ? Math.round((state.stats.gamesWon / state.stats.gamesPlayed) * 100) : 0;
    
    const generalStatsHTML = `
        <div class="hero-summary">
            <div class="hero-stat-card">
                <div class="hero-stat-label">BEST SCORE</div>
                <div class="hero-stat-value">${showScore(state.stats.bestScore)}</div>
            </div>
            <div class="hero-stat-card">
                <div class="hero-stat-label">WIN RATE</div>
                <div class="hero-stat-value">${winRate}%</div>
            </div>
            <div class="hero-stat-card">
                <div class="hero-stat-label">TOTAL GAMES</div>
                <div class="hero-stat-value">${state.stats.gamesPlayed || 0}</div>
            </div>
        </div>
        <div class="secondary-stats-list">
            <div class="secondary-stat-item">
                <span class="secondary-stat-label">GAMES WON</span>
                <span class="secondary-stat-value">${state.stats.gamesWon || 0}</span>
            </div>
            <div class="secondary-stat-item">
                <span class="secondary-stat-label">TOTAL SCORE</span>
                <span class="secondary-stat-value">${state.stats.totalScore || 0}</span>
            </div>
            <div class="secondary-stat-item">
                <span class="secondary-stat-label">PERFECT GAMES</span>
                <span class="secondary-stat-value">${state.stats.perfectGames || 0}</span>
            </div>
            <div class="secondary-stat-item">
                <span class="secondary-stat-label">TOTAL ATTEMPTS</span>
                <span class="secondary-stat-value">${state.stats.totalAttempts || 0}</span>
            </div>
            <div class="secondary-stat-item">
                <span class="secondary-stat-label">FAVORITE MODE</span>
                <span class="secondary-stat-value">${favoriteMode() ? `${modeLabel(favoriteMode().mode)} (${favoriteMode().games} games)` : '— yet'}</span>
            </div>
            <div class="secondary-stat-item">
                <span class="secondary-stat-label">AVERAGE WIN TIME</span>
                <span class="secondary-stat-value">${state.stats.avgWinTime ? Math.round(state.stats.avgWinTime) : 0}s</span>
            </div>
        </div>
        <div class="player-rank-card">
            <div class="player-rank-left">
                <div class="player-rank-title">${rankingProgress.currentTitle}</div>
                <div class="player-rank-level">Level ${rankingProgress.currentLevel}</div>
            </div>
            <div class="player-rank-right">
                <div class="player-rank-progress-bar">
                    <div class="player-rank-progress-fill" style="--fill:${rankingProgress.progressPercentage}%"></div>
                </div>
                <div class="player-rank-progress-text">
                    ${rankingProgress.expInCurrentLevel} / ${rankingProgress.expNeededForNextLevel} XP
                </div>
            </div>
        </div>
    `;

    const modeIcons = {
        classic: '🎯',
        chaos: '🌪️',
        math: '➗',
        daily: '📅',
        blitz: '⚡',
        bot: '🤖',
        breakthebot: '🧠',
        doublechaos: '🌀',
        streak: '🔥',
        sudden: '💀',
        reverse: '🔄'
    };

    // #20-22: Personal Bests excludes legacy 'bot' and unscored
    // 'practice'; every card shows best score, time and efficiency.
    const personalBestsHTML = `
        <div class="personal-bests-grid-cyber stats-frame">
            ${SCORED_MODES.map(mode => {
                const bests = personalBests[mode] || {};
                const score = (bests.bestScore === null || bests.bestScore === undefined || bests.bestScore === 'N/A') ? '—' : bests.bestScore;
                const time = bests.bestTime && bests.bestTime !== '—' ? bests.bestTime : '—';
                const eff = bests.bestEfficiency && bests.bestEfficiency !== 'N/A' ? bests.bestEfficiency : '—';
                return `
                <div class="mode-best-card-cyber">
                    <div class="mode-best-icon-cyber">${modeIcons[mode] || ''}</div>
                    <div class="mode-best-name-cyber">${modeLabel(mode)}</div>
                    <div class="mode-best-score-cyber">${score}</div>
                    <div class="mode-best-detail">Best time: ${time}</div>
                    <div class="mode-best-detail">Best efficiency: ${eff}</div>
                </div>`;
            }).join('')}
        </div>
    `;

    const modeStatsHTML = `
        <div class="personal-stats-section">
            <h3>📊 ${modeLabel(currentMode)} Mode - ${cap(currentDifficulty)}</h3>
            <div class="advanced-stats-grid">
                <div class="advanced-stat-item">
                    <div class="advanced-stat-label">Average Time per Game</div>
                    <div class="advanced-stat-value">${currentModeStats.averageTime}s</div>
                </div>
                <div class="advanced-stat-item">
                    <div class="advanced-stat-label">Average Attempts</div>
                    <div class="advanced-stat-value">${currentModeStats.averageAttempts}</div>
                </div>
                <div class="advanced-stat-item">
                    <div class="advanced-stat-label">Success Rate</div>
                    <div class="advanced-stat-value">${currentModeStats.successRate}%</div>
                </div>
                <div class="advanced-stat-item">
                    <div class="advanced-stat-label">Average Score</div>
                    <div class="advanced-stat-value">${currentModeStats.averageScore}</div>
                </div>
            </div>
        </div>
        <div class="personal-stats-section stats-frame">
            <h3>Best Scores by Mode</h3>
            <div class="mode-scores">
                ${SCORED_MODES.map(mode =>
                    `<div class="mode-score">${modeLabel(mode)}: ${showScore((state.stats.bestByMode || {})[mode]) || '—'}</div>`).join('')}
                <div class="mode-score mode-score--unscored">Practice: no score</div>
            </div>
        </div>
        ${state.stats.streak ? `
        <div class="personal-stats-section">
            <h3>Streak Mode Stats</h3>
            <div class="streak-stats">
                <div class="streak-stat">Games Played: ${state.stats.streak.gamesPlayed}</div>
                <div class="streak-stat">Games Won: ${state.stats.streak.gamesWon}</div>
                <div class="streak-stat">Best Streak: ${state.stats.streak.bestStreak}</div>
            </div>
        </div>
        ` : ''}
    `;

    const dailyStatsHTML = state.stats.dailyStats ? `
        <div class="personal-stats-section">
            <h3>Daily Challenge Stats</h3>
            <div class="daily-stats">
                <div class="daily-stat">Days Played: ${state.stats.dailyStats.daysPlayed}</div>
                <div class="daily-stat">Days Won: ${state.stats.dailyStats.daysWon}</div>
                <div class="daily-stat">Current Streak: ${state.stats.dailyStats.currentStreak}</div>
                <div class="daily-stat">Max Streak: ${state.stats.dailyStats.maxStreak}</div>
            </div>
        </div>
    ` : '<div class="personal-stats-section"><h3>Daily Challenge Stats</h3><div class="daily-stats">No daily stats yet.</div></div>';

    // Discoveries HTML
    const discoveriesHTML = renderDiscoveries();
    
    // Tabs (#40-42 markup, #63 roles): tablist/tab/tabpanel,
    // aria-selected + roving tabindex + arrow-key navigation.
    const tabs = [
        ['general','General'], ['bests','Personal Bests'], ['mode','Mode Stats'],
        ['daily','Daily Challenge'], ['discoveries','Discoveries 🔍']
    ];
    const panels = { general: generalStatsHTML, bests: personalBestsHTML,
        mode: modeStatsHTML, daily: dailyStatsHTML, discoveries: discoveriesHTML };
    content.innerHTML = `
        <div class="stats-tabs-wrapper">
            <div class="stats-tabs" role="tablist" aria-label="Personal stats sections">
                ${tabs.map(([key,label],i) =>
                    `<button class="tab-btn${i===0?' active':''}" role="tab" id="tabbtn-${key}"
                        data-tab="${key}" aria-controls="tab-${key}"
                        aria-selected="${i===0}" tabindex="${i===0?0:-1}">${label}</button>`).join('')}
            </div>
        </div>
        <div class="stats-content-wrapper">
            ${tabs.map(([key],i) =>
                `<div class="tab-content${i===0?'':' hidden'}" role="tabpanel" id="tab-${key}"
                    aria-labelledby="tabbtn-${key}" tabindex="0">${panels[key]}</div>`).join('')}
        </div>`;
    const tabBtns = [...content.querySelectorAll('.tab-btn')];
    function selectTab(btn, focus=false){
        tabBtns.forEach(b => {
            const active = b === btn;
            b.classList.toggle('active', active);
            b.setAttribute('aria-selected', String(active));
            b.tabIndex = active ? 0 : -1;
            const panel = content.querySelector('#tab-' + b.dataset.tab);
            if (panel) panel.classList.toggle('hidden', !active);
        });
        if (focus) btn.focus();
    }
    tabBtns.forEach((btn, i) => {
        btn.onclick = () => selectTab(btn);
        btn.onkeydown = (e) => {
            let j = null;
            if (e.key === 'ArrowRight') j = (i + 1) % tabBtns.length;
            else if (e.key === 'ArrowLeft') j = (i - 1 + tabBtns.length) % tabBtns.length;
            else if (e.key === 'Home') j = 0;
            else if (e.key === 'End') j = tabBtns.length - 1;
            if (j !== null) { e.preventDefault(); selectTab(tabBtns[j], true); }
        };
    });
}

export function showShareResultBtn(show, result) {
    const btn = document.getElementById('shareResultBtn');
    if (!btn) return;
    if (show && result) lastResult = { ...lastResult, ...result };
    btn.classList.toggle('hidden', !show);
    btn.onclick = show ? () => shareResultTo('native', lastResult) : null;
    const area = document.getElementById('feedbackArea');
    if (area && show) area.classList.remove('is-empty');
}

export function dailyShareText(result) {
    const state = getGameState();
    const trail = result.trail ||
        (state.guessHistory || []).map(h => h.heat || h.type);
    // #67/#72: date + emoji trail only — the secret is never included,
    // win or loss (buildDailyShareText has no secret parameter).
    return buildDailyShareText({
        date: result.date || dailyDateString(),
        win: result.win,
        attempts: result.attempts ?? result.numGuesses,
        maxAttempts: result.maxAttempts || DAILY_ATTEMPTS,
        trail,
        streak: state.stats.dailyStats ? state.stats.dailyStats.currentStreak : 0,
        url: window.location.href.split('#')[0].split('?')[0]
    });
}

/** THE share text (#69/#70): built once from the actual finished game. */
export function buildShareText(result = lastResult) {
    const state = getGameState();
    const r = result || { win:false, numGuesses:(state.guessHistory||[]).length,
        mode: state.gameMode, difficulty: state.difficulty, score:0, time:0 };
    if (r.mode === 'daily') return dailyShareText(r);
    const playerName = getItem('guessRushPlayerName') || '';
    const lines = [`GuessRush — ${modeLabel(r.mode)} (${cap(r.difficulty || state.difficulty)})`];
    if (playerName) lines.push(`Player: ${playerName}`);
    if (r.win) {
        lines.push(`✅ Won in ${r.numGuesses} ${r.numGuesses===1?'guess':'guesses'}` +
            (r.score ? ` · Score ${r.score}` : '') + (r.time ? ` · ${r.time}s` : ''));
        // #68: "beat my score" carries the actual score + challenge link
        lines.push(r.score ? `Can you beat my score of ${r.score}?` : 'Can you beat me?');
    } else {
        lines.push(`❌ Lost after ${r.numGuesses} ${r.numGuesses===1?'guess':'guesses'}` +
            (r.time ? ` · ${r.time}s` : ''));
        lines.push('Think you can do better?');
    }
    lines.push(challengeLink(r));
    lines.push('#GuessRushGame');
    return lines.join('\n');
}

async function copyText(text, feedbackEl) {
    try {
        await navigator.clipboard.writeText(text);
        if (feedbackEl) feedbackEl.textContent = 'Copied — paste it anywhere!';
        else displayFeedbackMessage('Result copied to clipboard!', 'success');
        return true;
    } catch {
        window.prompt('Copy this:', text);
        return false;
    }
}
export async function copyChallengeLink(result = lastResult, feedbackEl = null) {
    const link = challengeLink(result);
    const ok = await copyText(link, feedbackEl);
    if (ok && !feedbackEl) displayFeedbackMessage('Challenge link copied — send it to a friend!', 'success');
    if (ok && feedbackEl) feedbackEl.textContent = 'Challenge link copied — send it to a friend!';
    return link;
}

/** THE share dispatcher (#70/#71): every button/channel goes here. */
export async function shareResultTo(channel, result = lastResult, feedbackEl = null) {
    const text = buildShareText(result);
    if (channel === 'whatsapp') {
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    } else if (channel === 'facebook') {
        // Facebook's sharer ignores prefilled text (quote= is dead), so
        // copy the result first and open the sharer for the link; the
        // player pastes the text into the post. (#71)
        await copyText(text, feedbackEl);
        if (feedbackEl) feedbackEl.textContent = 'Result copied — paste it into your Facebook post.';
        else displayFeedbackMessage('Result copied — paste it into your Facebook post.', 'success');
        window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(challengeLink(result))}`,
            '_blank', 'noopener');
    } else if (channel === 'native' && navigator.share) {
        try { await navigator.share({ text }); } catch { /* user cancelled */ }
    } else { // copy, or native without Web Share
        await copyText(text, feedbackEl);
    }
    return text;
}
export function shareResult(result) { // back-compat name, same path
    if (result) lastResult = { ...lastResult, ...result };
    return shareResultTo('native', lastResult);
}

export function renderAchievementsPanel() {
    const panel = document.getElementById('achievementsPanelList');
    if (!panel) return;
    panel.innerHTML = '';
    const state = getGameState();
    const allAchievementNames = Object.keys(achievementDescriptions);
    for (const name of allAchievementNames) {
        const desc = getAchievementDescription(name) || '';
        let tier = null;
        let unlocked = false;
        if (Array.isArray(state.achievementsTiers[name]) && state.achievementsTiers[name].length > 0) {
            tier = state.achievementsTiers[name][0];
            unlocked = true;
        }
        let icon = unlocked ? (tierIcons[tier] || '🏆') : '❓';
        let color = unlocked ? (tierColors[tier] || '#fff') : '#888';
        let label = unlocked ? (tier ? tier.charAt(0).toUpperCase() + tier.slice(1) : '') : 'Locked';
        let extra = '';
        if (name === 'Game Master' && !unlocked) {
            extra = '<div class="achievement-panel-secret">Secret achievement</div>';
        }
        const item = document.createElement('div');
        item.className = 'achievement-panel-item' + (unlocked ? '' : ' achievement-panel-locked');
        if (unlocked && tier) item.setAttribute('data-tier', tier);
        item.innerHTML = `
            <span class="achievement-panel-icon achievement-panel-icon--${tier || 'locked'}">${icon}</span>
            <div class="achievement-panel-info">
                <div class="achievement-panel-name">${escapeHtml(name)} <span class="achievement-panel-tier">${escapeHtml(label)}</span></div>
                <div class="achievement-panel-description">${escapeHtml(desc)}</div>
                ${extra}
            </div>
        `;
        panel.appendChild(item);
    }
}

export function handleResetAchievements() {
    if (confirm('Are you sure you want to reset all achievements? This cannot be undone.')) { 
        setGameState(state => ({ ...state, achievementsTiers: {}, achievements: new Set(), achievementsEarnedThisRound: [] }));
        saveToLocalStorage();
        updateStatsDisplay();
        updateAchievementsDisplay();
        displayFeedbackMessage('Achievements have been reset', 'hint');
    }
}

export function handleResetStats() {
    if (confirm('Are you sure you want to reset all statistics? This cannot be undone.')) { 
        const resetStats = {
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
        };
        
        const resetEasterEggs = {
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
        };
        
        setGameState(state => ({ ...state, stats: resetStats, easterEggs: resetEasterEggs }));
        
        removeItem('guessRush_discoveries');
        removeItem('guessRush_milestones');
        
        saveToLocalStorage();
        updateStatsDisplay();
        
        const personalStatsModal = document.getElementById('personalStatsModal');
        if (personalStatsModal && !personalStatsModal.classList.contains('hidden')) {
            const content = document.getElementById('personalStatsContent');
            if (content) {
                const discoveriesTab = content.querySelector('#tab-discoveries');
                if (discoveriesTab) {
                    discoveriesTab.innerHTML = renderDiscoveries();
                }
            }
        }
        
        displayFeedbackMessage('Statistics and discoveries have been reset', 'hint');
    }
}

export function showDailyResultModal(result) {
    const modal = document.getElementById('dailyResultModal');
    const textDiv = document.getElementById('dailyResultText');
    const shareBtn = document.getElementById('shareDailyResult');
    const closeBtn = document.getElementById('closeDailyResult');
    if (!modal || !textDiv || !shareBtn || !closeBtn) {
        showDailyResultMessage(result);
        return;
    }
    // The modal itself may tell the player the number (their own game);
    // the SHARE text never does (#67).
    textDiv.innerHTML = result.win
        ? `You already played today's Daily Challenge and <b>WON</b> in <b>${result.attempts}</b> attempts!<br>Come back tomorrow!`
        : `You already played today's Daily Challenge and <b>did not win</b>.<br>The number was <b>${result.number}</b>.<br>Come back tomorrow!`;
    const dailyResult = { win: result.win, numGuesses: result.attempts,
        attempts: result.attempts, mode: 'daily', difficulty: 'easy',
        trail: result.trail, date: result.date };
    lastResult = dailyResult;
    const preview = document.getElementById('dailySharePreview');
    if (preview) preview.textContent = buildShareText(dailyResult);
    updateDailyCountdown();
    shareBtn.onclick = async () => {
        await shareResultTo('copy', dailyResult);
        shareBtn.textContent = 'Copied!';
        setTimeout(() => shareBtn.textContent = 'Share Result', 1200);
    };
    // Esc/backdrop/Close all land here: input stays disabled (Daily is
    // done) but the permanent New Game button is enabled and focused,
    // so the player is never stranded (#1).
    const onClose = () => {
        const ng = document.getElementById('newGameBtn');
        if (ng) ng.focus();
    };
    closeBtn.onclick = () => closeModalEl(modal);
    modal.onclick = (e) => { if (e.target === modal) closeModalEl(modal); };
    openModalEl(modal, { initialFocus: closeBtn, onClose });
}

function handleGuess() {
    const result = gameLogicHandleGuess();
    if (!result) return;
    if (result.type === 'daily_already_played') {
        displayFeedbackMessage(
            result.result.win
                ? `You already played today's Daily Challenge and WON in ${result.result.attempts} attempts!`
                : `You already played today's Daily Challenge and did not win. The number was ${result.result.number}.`,
            result.result.win ? 'success' : 'error'
        );
        elements.guessInput.disabled = true;
        elements.submitGuess.disabled = true;
        elements.helpButton.disabled = true;
        showDailyResultModal(result.result);
        return;
    }
    // Rejected guesses (invalid input, game already over, waiting for
    // the bot) only show a message: no modal, no stats, no timers.
    if (result.type === 'game_over' || result.type === 'ui-error' ||
        (result.type === 'error' && /^(Please enter|Wait for)/.test(result.message || ''))) {
        displayFeedbackMessage(result.message, 'error');
        setGuessError(result.message); // #66 aria-invalid + describedby
        elements.guessInput.focus();   // #51 focus back to the input
        elements.guessInput.select?.();
        return;
    }
    setGuessError('');
    if (result.type === 'hint') {
        displayFeedbackMessage(result.message, result.heat || result.guessType || 'hint');
        elements.guessInput.value = '';
    }
    updateGuessHistoryDisplay();
    updateUI();
    const state = getGameState();
    if (result.continueStreak) {
        elements.guessInput.value = '';
        displayFeedbackMessage(result.message, 'success');
        updateGuessHistoryDisplay();
        updateUI();
        saveToLocalStorage();
        elements.guessInput.focus();
        return;
    }
    if (result.type === 'success' || result.type === 'error') {
        const achievements = state.achievementsEarnedThisRound || [];
        let multiplier = 1;
        if (state.gameMode !== 'daily') {
            if (state.difficulty === 'medium') multiplier = 1.2;
            else if (state.difficulty === 'hard') multiplier = 1.4;
            else if (state.difficulty === 'chaos') multiplier = 1.6;
        }
        const gameData = {
            score: result.score || 0,
            winTime: result.winTime ?? result.time ?? 0,
            numGuesses: result.numGuesses,
            achievements,
            win: result.type === 'success',
            mode: result.mode || state.gameMode,
            difficulty: state.difficulty,
            usedHelp: state.usedHelp,
            targetNumber: getCurrentNumber(),
            guessHistory: state.guessHistory || [],
            minRange: state.minRange,
            maxRange: state.maxRange,
            scoreDetails: {
                numGuesses: result.numGuesses,
                winTime: result.winTime ?? result.time ?? 0,
                usedHelp: state.usedHelp,
                multiplier
            }
        };
        lastResult = { win: gameData.win, numGuesses: gameData.numGuesses,
            mode: gameData.mode, difficulty: gameData.difficulty,
            score: gameData.score, time: gameData.winTime,
            trail: (gameData.guessHistory || []).map(h => h.heat || h.type) };
        showEndGameModal(gameData);
        showShareResultBtn(true, lastResult);
        elements.guessInput.disabled = true;
        elements.submitGuess.disabled = true;
        elements.helpButton.disabled = true;
        saveToLocalStorage();
        updateStatsDisplay();
        updateAchievementsDisplay();
        return;
    }
    if (state.gameMode === 'breakthebot' && state.botTurn) {
        elements.guessInput.disabled = true;
        elements.submitGuess.disabled = true;
        elements.helpButton.disabled = true;
        setTimeout(() => {
            import('./gameLogic.js').then(mod => {
                mod.breakTheBotTakeTurn();
                updateBotGuessHistoryDisplay();
                updateUI();
                const stateNow = getGameState();
                if (!stateNow.gameOver && !stateNow.botTurn) {
                    elements.guessInput.disabled = false;
                    elements.submitGuess.disabled = false;
                    elements.helpButton.disabled = false;
                    elements.guessInput.focus();
                }
                saveToLocalStorage();
            });
        }, 700);
    } else if (!getGameState().gameOver) {
        elements.guessInput.value = '';
        elements.guessInput.focus(); // #51 ready for the next guess
    }
    saveToLocalStorage();
}

function handleHelp() {
    const result = gameLogicHandleHelp();
    if (result) {
        displayFeedbackMessage(result.message, result.type);
        if (elements.guessInput && !elements.guessInput.disabled) elements.guessInput.focus();
    }
}

export function startNewGame() {
    elements.guessInput.disabled = false;
    elements.submitGuess.disabled = false;
    elements.helpButton.disabled = false;
    elements.guessInput.value = '';
    setGuessError('');
    elements.feedbackMessage.textContent = '';
    const fbArea = document.getElementById('feedbackArea');
    if (fbArea) fbArea.classList.add('is-empty');
    setGuessHistory([]);
    updateGuessHistoryDisplay();
    const botHistoryDiv = document.getElementById('botGuessHistory');
    if (botHistoryDiv) { botHistoryDiv.innerHTML = ''; botHistoryDiv.classList.add('hidden'); }
    showShareResultBtn(false);
    const result = gameLogicStartNewGame(challengeSeed ? {seed: challengeSeed} : {}); challengeSeed = null;
    if (result) {
        if (result.type === 'daily_restored') {
            setGuessHistory(getGameState().guessHistory || []);
            updateGuessHistoryDisplay(); updateUI();
            displayFeedbackMessage('Daily Challenge restored — your guesses are back.', 'info');
        }
        if (result.type === 'daily_already_played') {
            showDailyResultModal(result.result);
            elements.guessInput.disabled = true;
            elements.submitGuess.disabled = true;
            elements.helpButton.disabled = true;
            return;
        }
    }
    updateModeExplanation();
    updateDifficultyExplanation();
    updateAchievementsDisplay();
    updateUI();
    updateRangeBar();
}

function showDailyResultMessage(result) {
    return gameLogicShowDailyResultMessage(result);
}

export function updatePlayerProfile() {
    const playerProfile = document.getElementById('playerProfile');
    const playerAvatar = document.getElementById('playerAvatar');
    const playerNameProfile = document.getElementById('playerNameProfile');
    const playerTier = document.getElementById('playerTier');
    const playerFavoriteMode = document.getElementById('playerFavoriteMode');
    const state = getGameState();
    const playerName = getItem('guessRushPlayerName') || state.playerName || '';
    if (!playerName) {
        if (playerProfile) playerProfile.classList.add('hidden');
        return;
    }
    if (playerProfile) playerProfile.classList.remove('hidden');
    const initials = playerName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0,2);
    if (playerAvatar) playerAvatar.textContent = initials;
    if (playerNameProfile) playerNameProfile.textContent = playerName;
    const tierOrder = ['platinum','gold','silver','bronze'];
    let highestTier = 'bronze';
    if (state.achievementsTiers) {
        for (const tier of tierOrder) {
            if (Object.values(state.achievementsTiers).some(arr => arr.includes(tier))) {
                highestTier = tier;
                break;
            }
        }
    }
    if (playerTier) {
        playerTier.textContent = highestTier.charAt(0).toUpperCase() + highestTier.slice(1);
        playerTier.className = 'player-tier-badge ' + highestTier;
    }
    const fav = favoriteMode();
    if (playerFavoriteMode) playerFavoriteMode.textContent =
        fav ? `Favorite: ${modeLabel(fav.mode)}` : '';
}

if (typeof window !== 'undefined') window.displayFeedbackMessage = displayFeedbackMessage;
// #92: no window.updateUI / window.startNewGame globals. Timer modes
// are covered by the guessrush:update-ui event + timeLeft poll in
// setupEventListeners; everything else imports these functions.

// ---- timer circle (#65: visual is aria-hidden; a polite live region
// announces only at coarse thresholds, not every second) ----
let lastTimerAnnounced = null;
function updateTimerCircle(timeLeft, totalTime) {
    const container = document.getElementById('timerCircleContainer');
    if (!container) return;
    if (typeof timeLeft !== 'number' || typeof totalTime !== 'number' || totalTime <= 0) {
        container.classList.add('hidden');
        container.innerHTML = '';
        lastTimerAnnounced = null;
        return;
    }
    container.classList.remove('hidden');
    const radius = 28;
    const circumference = 2 * Math.PI * radius;
    const percent = Math.max(0, Math.min(1, timeLeft / totalTime));
    const colorClass = percent <= 0.33 ? 'danger' : percent <= 0.66 ? 'warning' : '';
    container.innerHTML = `
      <svg class="timer-svg" width="64" height="64" aria-hidden="true">
        <circle class="timer-bg" cx="32" cy="32" r="${radius}" fill="none" />
        <circle class="timer-fg ${colorClass}" cx="32" cy="32" r="${radius}" fill="none"
          stroke-dasharray="${circumference}"
          stroke-dashoffset="${circumference * (1 - percent)}" />
      </svg>
      <div class="timer-text">${timeLeft}</div>`;
    const announceAt = [30, 20, 15, 10, 5, 4, 3, 2, 1];
    if (announceAt.includes(timeLeft) && lastTimerAnnounced !== timeLeft) {
        lastTimerAnnounced = timeLeft;
        const live = document.getElementById('timerLive');
        if (live) live.textContent = `${timeLeft} seconds left`;
    }
}

// ---- single unified end-of-game modal (#50), win and loss ----
export function showEndGameModal(gameData) {
    const modal = document.getElementById('endGameModal');
    if (!modal) return;
    const win = !!gameData.win;
    lastResult = { win, numGuesses: gameData.numGuesses, mode: gameData.mode,
        difficulty: gameData.difficulty, score: gameData.score || 0,
        time: gameData.winTime || 0,
        trail: (gameData.guessHistory || []).map(h => h.heat || h.type) };
    modal.dataset.result = win ? 'win' : 'loss';
    const content = modal.querySelector('.end-game-content');
    if (content) {
        content.classList.toggle('is-win', win);
        content.classList.toggle('is-loss', !win);
        content.classList.toggle('victory-screen-content', win);
        content.classList.toggle('game-over-screen-content', !win);
    }
    const state = getGameState();
    const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setText('endGameTitle', win ? '🎉 Victory! 🎉' : '💀 Game Over 💀');
    const subtitle = `${modeLabel(gameData.mode)} Mode – ${cap(gameData.difficulty)}` +
        (gameData.usedHelp ? ' – Hints Used' : ' – No Hints Used');
    setText('endGameSubtitle', subtitle);
    setText('endScore', gameData.score || 0);
    setText('endTime', `${gameData.winTime || 0} sec`);
    setText('endGuesses', gameData.numGuesses || 0);
    setText('endMode', modeLabel(gameData.mode));
    const scoreRow = document.getElementById('endScoreRow');
    if (scoreRow) scoreRow.classList.toggle('hidden', !win && !(gameData.score > 0));

    // player line
    const playerInfoLine = document.getElementById('endPlayerInfo');
    if (playerInfoLine) {
        const playerName = getItem('guessRushPlayerName') || state.playerName || '';
        const initials = playerName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
        let highestTier = 'bronze';
        for (const tier of ['platinum','gold','silver','bronze']) {
            if (state.achievementsTiers &&
                Object.values(state.achievementsTiers).some(arr => arr.includes(tier))) {
                highestTier = tier; break;
            }
        }
        playerInfoLine.classList.toggle('hidden', !playerName);
        playerInfoLine.innerHTML = playerName ? `
            <span class="player-avatar player-tier-${highestTier}">${escapeHtml(initials)}</span>
            <span class="player-name">${escapeHtml(playerName)}</span>
            <span class="player-tier-badge ${highestTier}">${cap(highestTier)}</span>` : '';
    }
    // personalized feedback
    const feedbackEl = document.getElementById('endPersonalizedFeedback');
    if (feedbackEl) {
        if (win) {
            const n = gameData.numGuesses;
            let msg = n === 1 ? '🎯 Perfect! First try!'
                : n <= 3 ? `🚀 Excellent! Solved in ${n} guesses!`
                : n <= 5 ? `👍 Great job! Solved in ${n} guesses!`
                : n <= 8 ? `✅ Well done! Solved in ${n} guesses!`
                : `🎉 Victory! Solved in ${n} guesses!`;
            if (gameData.winTime <= 30) msg += ' ⚡ Lightning fast!';
            else if (gameData.winTime <= 60) msg += ' ⏱️ Quick thinking!';
            feedbackEl.textContent = msg;
        } else {
            const hist = gameData.guessHistory || [];
            const diff = hist.length && gameData.targetNumber
                ? Math.abs(hist[hist.length - 1].value - gameData.targetNumber) : null;
            feedbackEl.textContent = diff === null ? "💪 Don't give up! Try again!"
                : diff <= 2 ? '😱 So close! You were almost there!'
                : diff <= 5 ? '😅 Almost got it! That was close!'
                : diff <= 10 ? '🤔 Good effort! You were on the right track!'
                : "💪 Keep trying! You'll get it next time!";
        }
    }
    // perfect + target reveal
    const wasPerfect = win && isPerfectGame(gameData.numGuesses, gameData.winTime, gameData.usedHelp);
    const perfectIndicator = document.getElementById('perfectGameIndicator');
    if (perfectIndicator) {
        perfectIndicator.classList.toggle('hidden', !wasPerfect);
        if (wasPerfect) setText('perfectGamesCount', state.stats.perfectGames || 0);
        if (wasPerfect) triggerConfetti();
    }
    const targetReveal = document.getElementById('targetReveal');
    if (targetReveal) {
        targetReveal.classList.toggle('hidden', win);
        if (!win) setText('targetNumber', gameData.targetNumber ?? '?');
    }
    // self comparison: logic compared BEFORE updating bests (#2)
    const selfComparison = document.getElementById('endSelfComparison');
    if (selfComparison) {
        const pb = state.lastPersonalBest;
        const score = gameData.score || 0;
        if (win && pb && pb.isNew) {
            selfComparison.innerHTML = `<span class="arrow-best">⭐</span> <b>New Personal Best!</b>` +
                (pb.previous != null ? ` <span class="delta-up">(+${score - pb.previous})</span>` : '');
        } else if (win && pb && pb.isTied) {
            selfComparison.innerHTML = '<span class="arrow-best">⭐</span> <b>Tied Personal Best!</b>';
        } else if (pb && pb.previous != null) {
            selfComparison.innerHTML = `<span class="arrow-down">↓</span> <span>Best: <b>${pb.previous}</b></span>`;
        } else {
            selfComparison.innerHTML = win ? '<span class="arrow-best">⭐</span> <b>New Personal Best!</b>' : '';
        }
    }
    // achievements this round (#25 heading only claims unlocks that exist)
    const achievements = gameData.achievements || [];
    const achSection = document.getElementById('endAchievementsSection');
    const achList = document.getElementById('endAchievementsList');
    if (achSection && achList) {
        achSection.classList.toggle('hidden', achievements.length === 0);
        achList.innerHTML = '';
        achievements.forEach((achievement, index) => {
            const el = document.createElement('div');
            el.className = `achievement-end ${achievement.tier}`;
            el.style.animationDelay = `${index * 0.2}s`;
            el.textContent = `${achievement.name} ${cap(achievement.tier)}`;
            achList.appendChild(el);
        });
    }
    updateNextAchievementHint();
    showNearAchievementTracker(gameData); // #10 rendered in end modal
    updateNearMissAnalysis(gameData);
    // first-win name prompt
    const namePrompt = document.getElementById('endNamePrompt');
    if (namePrompt) {
        const show = win && !getItem('guessRushPlayerName') &&
            !getItem('guessRushNameSkipped') && (state.stats.gamesWon || 0) <= 1;
        namePrompt.classList.toggle('hidden', !show);
        const saveBtn = document.getElementById('endNameSave');
        const skipBtn = document.getElementById('endNameSkip');
        const nameInput = document.getElementById('endNameInput');
        if (saveBtn) saveBtn.onclick = () => {
            const name = nameInput.value.trim();
            if (name) {
                setItem('guessRushPlayerName', name);
                setGameState(st => ({ ...st, playerName: name }));
                updatePlayerNameDisplay(); updatePlayerProfile();
            }
            namePrompt.classList.add('hidden');
        };
        if (skipBtn) skipBtn.onclick = () => {
            setItem('guessRushNameSkipped', true);
            namePrompt.classList.add('hidden');
        };
    }
    // daily share preview (no secret, either result)
    const dailyPreview = document.getElementById('endDailyShare');
    if (dailyPreview) {
        const isDaily = gameData.mode === 'daily';
        dailyPreview.classList.toggle('hidden', !isDaily);
        if (isDaily) dailyPreview.textContent = buildShareText(lastResult);
    }
    const shareFeedback = document.getElementById('endShareFeedback');
    if (shareFeedback) shareFeedback.textContent = '';
    const wire = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    wire('endShareWhatsApp', () => shareResultTo('whatsapp', lastResult, shareFeedback));
    wire('endShareFacebook', () => shareResultTo('facebook', lastResult, shareFeedback));
    wire('endShareCopy', () => shareResultTo('copy', lastResult, shareFeedback));
    wire('endChallengeFriend', () => copyChallengeLink(lastResult, shareFeedback));
    setText('endPlayAgain', win ? 'Play Again' : 'Try Again');
    // #1: Play Again, Close, Esc and backdrop all end in a playable
    // state — a fresh game (or, for a finished Daily, the enabled
    // permanent New Game button focused). Never a disabled input
    // with no way forward.
    const finish = (again) => {
        closeModalEl(modal, { runOnClose: false });
        if (gameData.mode === 'daily' && !again) {
            const ng = document.getElementById('newGameBtn');
            if (ng) ng.focus();
            return;
        }
        startNewGame();
        if (elements.guessInput && !elements.guessInput.disabled) elements.guessInput.focus();
        else { const ng = document.getElementById('newGameBtn'); if (ng) ng.focus(); }
    };
    wire('endPlayAgain', () => finish(true));
    wire('endClose', () => finish(false));
    modal.onclick = (e) => { if (e.target === modal) finish(false); };
    openModalEl(modal, {
        initialFocus: document.getElementById('endPlayAgain'),
        onClose: () => finish(false) // Esc path
    });
}
// Back-compat names for importers; both are the one modal now.
export const showEnhancedVictoryScreen = (d) => showEndGameModal({ ...d, win: true });
export const showEnhancedGameOverScreen = (d) => showEndGameModal({ ...d, win: false });

function updateNextAchievementHint() {
    const state = getGameState();
    const hintContainer = document.getElementById('nextAchievementHint');
    const hintText = document.getElementById('nextAchievementText');
    if (!hintContainer || !hintText) return;
    findNextAchievement(state).then(nextAchievement => {
        if (nextAchievement) {
            hintText.textContent = nextAchievement.description;
            hintContainer.classList.remove('hidden');
            const section = document.getElementById('endAchievementsSection');
            if (section) section.classList.remove('hidden');
            const heading = document.getElementById('endAchievementsHeading');
            const list = document.getElementById('endAchievementsList');
            if (heading && list && !list.children.length)
                heading.textContent = 'Next achievement';
        } else {
            hintContainer.classList.add('hidden');
        }
    });
}
async function findNextAchievement(state) {
    const { tieredAchievements } = await import('./achievements.js');
    for (const [name, tiers] of Object.entries(tieredAchievements)) {
        for (const tierData of tiers) {
            const currentTier = state.achievementsTiers[name] ? state.achievementsTiers[name][0] : null;
            const tierIndex = ['bronze', 'silver', 'gold', 'platinum'].indexOf(tierData.tier);
            const currentIndex = currentTier ? ['bronze', 'silver', 'gold', 'platinum'].indexOf(currentTier) : -1;
            if (tierIndex > currentIndex && tierData.condition) {
                return { name, tier: tierData.tier, description: tierData.description };
            }
        }
    }
    return null;
}
function updateNearMissAnalysis(gameData) {
    const container = document.getElementById('nearMissAnalysis');
    const text = document.getElementById('nearMissText');
    if (!container || !text) return;
    const hist = gameData.guessHistory || [];
    const target = gameData.targetNumber;
    if (gameData.win || !target || hist.length === 0) {
        container.classList.add('hidden');
        return;
    }
    let closest = null, minDiff = Infinity;
    for (const g of hist) {
        const d = Math.abs(g.value - target);
        if (d < minDiff) { minDiff = d; closest = g; }
    }
    const range = gameData.maxRange - gameData.minRange;
    if (minDiff <= Math.max(5, Math.floor(range * 0.1)) && closest) {
        container.classList.remove('hidden');
        let msg = minDiff <= 2 ? `You were only ${minDiff} away! That's incredibly close!`
            : minDiff <= 5 ? `You were ${minDiff} numbers away. Almost got it!`
            : minDiff <= 10 ? `You were ${minDiff} numbers away. Good effort!`
            : `You were ${minDiff} numbers away. Keep trying!`;
        msg += closest.value < target
            ? ' The number was higher than your closest guess.'
            : ' The number was lower than your closest guess.';
        text.textContent = msg;
    } else {
        container.classList.add('hidden');
    }
}
async function showNearAchievementTracker(gameData) {
    const panel = document.getElementById('endNearAchievement');
    if (!panel) return;
    panel.innerHTML = '';
    panel.classList.add('hidden');
    const state = getGameState();
    const { tieredAchievements } = await import('./achievements.js');
    const tierOrder = ['bronze','silver','gold','platinum'];
    const thresholds = { 'Total Wins':[1,10,25,50], 'Perfect Game':[1,3,5,10], 'Streak Master':[1,4,8,12] };
    const current = { 'Total Wins': state.stats?.gamesWon,
        'Perfect Game': state.stats?.perfectGames, 'Streak Master': state.streakCurrent };
    for (const [name, tiers] of Object.entries(tieredAchievements)) {
        if (!(name in thresholds) || current[name] === undefined) continue;
        for (const tierData of tiers) {
            const tierIndex = tierOrder.indexOf(tierData.tier);
            const cur = state.achievementsTiers[name]?.[0];
            const curIndex = cur ? tierOrder.indexOf(cur) : -1;
            if (tierIndex <= curIndex) continue;
            const needed = thresholds[name][tierIndex] - current[name];
            if (needed > 0 && needed <= 2) {
                panel.innerHTML = `<span class="hint-icon">💡</span> <span>Only <span class="hint-number">${needed}</span> more to unlock <b>${escapeHtml(name)} (${cap(tierData.tier)})</b>!</span>`;
                panel.classList.remove('hidden');
                return;
            }
        }
    }
}
