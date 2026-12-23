import { initGame, updatePlayerNameDisplay } from './ui.js';
import { initTutorial } from './welcome.js';

// Play immediately: no welcome gate, no name prompt up front.
// Help/tutorial live behind the "?" button; the name is asked
// after the first win.
window.addEventListener('DOMContentLoaded', () => {
    initGame();
    initTutorial();
    updatePlayerNameDisplay();
});
