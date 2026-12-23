// Optional tutorial inside the Help (?) modal. There is no welcome
// gate anymore: players play immediately, help is one click away,
// and the name is only asked after the first win (see ui.js).
import { parseGuessInput, getGuessFeedback } from './logic.js';

let tutorialNumber = 0;
let tutorialAttempts = 4;
let initialized = false;

export function initTutorial() {
    if (initialized) return;
    initialized = true;
    const submit = document.getElementById('tutorialSubmit');
    const input = document.getElementById('tutorialGuessInput');
    const restart = document.getElementById('tutorialRestart');
    if (!submit || !input) return;
    submit.addEventListener('click', handleTutorialGuess);
    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleTutorialGuess();
    });
    if (restart) restart.addEventListener('click', startTutorial);
    startTutorial();
}

export function startTutorial() {
    tutorialNumber = Math.floor(Math.random() * 10) + 1;
    tutorialAttempts = 4;
    const attemptsSpan = document.getElementById('tutorialAttempts');
    const feedback = document.getElementById('tutorialFeedback');
    const history = document.getElementById('tutorialHistory');
    const input = document.getElementById('tutorialGuessInput');
    const submit = document.getElementById('tutorialSubmit');
    if (attemptsSpan) attemptsSpan.textContent = tutorialAttempts;
    if (feedback) feedback.textContent = '';
    if (history) history.innerHTML = '';
    if (input) { input.value = ''; input.disabled = false; input.setAttribute('aria-invalid','false'); }
    if (submit) submit.disabled = false;
}

function handleTutorialGuess() {
    const input = document.getElementById('tutorialGuessInput');
    const feedbackEl = document.getElementById('tutorialFeedback');
    const attemptsSpan = document.getElementById('tutorialAttempts');
    const history = document.getElementById('tutorialHistory');
    const submit = document.getElementById('tutorialSubmit');
    const parsed = parseGuessInput(input.value, 1, 10);
    if (!parsed.ok) {
        feedbackEl.textContent = 'Please enter a number between 1 and 10';
        input.setAttribute('aria-invalid', 'true'); // describedby=tutorialFeedback
        input.focus();
        input.select?.();
        return;
    }
    input.setAttribute('aria-invalid', 'false');
    const guess = parsed.value;
    tutorialAttempts = Math.max(0, tutorialAttempts - 1);
    if (attemptsSpan) attemptsSpan.textContent = tutorialAttempts;

    const fb = getGuessFeedback({
        guess, secret: tutorialNumber, minRange: 1, maxRange: 10
    });
    const item = document.createElement('div');
    item.className = 'guess-item';
    item.innerHTML = `<span class="guess-number">${guess}</span> <span class="guess-feedback ${fb.guessType}">${fb.emoji} ${fb.label}${fb.direction ? ` · ${fb.direction === 'higher' ? '⬆️' : '⬇️'} try ${fb.direction}` : ''}</span>`;
    if (history) history.appendChild(item);

    if (fb.correct) {
        feedbackEl.textContent = `🎉 Correct! The number was ${tutorialNumber}. You're ready — close help and play!`;
        input.disabled = true;
        submit.disabled = true;
        return;
    }
    feedbackEl.textContent = fb.message;
    input.value = '';
    input.focus();
    if (tutorialAttempts === 0) {
        feedbackEl.textContent = `Out of attempts — the number was ${tutorialNumber}. Restart the tutorial or just play for real!`;
        input.disabled = true;
        submit.disabled = true;
    }
}
