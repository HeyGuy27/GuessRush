# 🎮 GuessRush

An interactive number-guessing game with 11 modes, tiered achievements,
player stats and four themes — plain HTML/CSS/JavaScript, no build step.

## 👉 [Play Now](https://heyguy27.github.io/GuessRush/)

![GuessRush home screen (dark theme)](docs/screenshot-home.png)

| Light theme | Mobile |
| --- | --- |
| ![Light theme](docs/screenshot-light.png) | ![Mobile layout](docs/screenshot-mobile.png) |

## How to play

Guess the secret number within the range before your attempts run out.
After each guess you get HOT/COLD feedback (HOT = within 5) plus a
higher/lower hint. The **Hint!** button narrows the range around the
secret number; you can use it more than once, and each hint narrows
further. First-time players get a short welcome flow with a tutorial.

**Scoring:** 1000 base points, −50 per guess beyond the first, −2 per
second, −100 if you used a hint, then a difficulty multiplier
(Easy ×1, Medium ×1.2, Hard ×1.4, Chaos ×1.6). Score never goes below 0.
Practice mode earns no score or achievements.

## Game modes (11)

| Mode | Rules |
| --- | --- |
| 🎯 Classic | Fixed range, limited attempts. |
| 🌪️ Chaos | The secret number changes every 15 seconds (visible countdown, starts after your first valid guess). You lose only when attempts run out. |
| ➗ Math | Extra mathematical hints (prime, even/odd, divisors, …). |
| 📅 Daily Challenge | Same secret for every player: fixed 1–100, 12 attempts, seeded by the UTC date — difficulty does not affect it. One scored game per UTC day. |
| 🔥 Streak | Win 12 rounds in a row; each win grows the range by 50 and removes an attempt. |
| 🔄 Reverse | HOT/COLD feedback is reversed. |
| ⚡ Blitz | 30-second countdown, starting after your first valid guess. |
| 💀 Sudden Death | One guess only. |
| 🧠 Break the Bot | Take turns guessing against the bot; unlimited attempts, first to find the number wins. |
| 🌀 Double Chaos | Range and secret number both change every 15 seconds (countdown starts after your first valid guess). |
| 🧩 Practice | Unlimited attempts, no timer, no score/achievements. |

**Difficulties** (where they apply): Easy 1–100 / 12 attempts,
Medium 1–250 / 10, Hard 1–500 / 8, Chaos 1–1000 / 5.
Streak and Daily ignore difficulty; Double Chaos uses wider ranges
(1–200 / 1–400 / 1–600 / 1–1000).

## Achievements & stats

Tiered achievements (Bronze → Platinum, highest qualifying tier wins)
for speed, range, hints, streaks, bot wins, daily wins and more —
including the secret **Game Master**, which requires every other
achievement. Progress, personal bests, daily streaks, XP/rank and
hidden discoveries are tracked in `localStorage`.

Themes: Light, Dark, Neon, Pastel. Keyboard: Enter submits a guess,
Esc clears the input, Ctrl+1…4 switch themes,
Ctrl+Shift+R resets stats, Ctrl+Shift+A resets achievements.

## Tech

- Vanilla HTML5/CSS3/JavaScript (ES modules), no framework or bundler
- `logic.js` — pure, browser-safe game logic (scoring, strict input
  validation, daily seed, achievement tiers, state cloning/serialization)
- `gameLogic.js`, `state.js`, `ui.js`, `achievements.js`,
  `statsManager.js`, `storage.js`, `welcome.js`, `easterEggs.js`,
  `config.js`, `difficulty.js` — game flow, state, rendering and support
- `localStorage` persistence (Set/Infinity-safe serialization)
- canvas-confetti via CDN for win animations (with a local fallback)

## Tests

```bash
npm test
```

Runs the `node:test` suite in `tests/` (scoring, validation, daily
determinism, state/storage round-trips, achievement tiers). CI runs
the same command on every push and pull request
(`.github/workflows/ci.yml`). No dependencies to install.

To run locally, serve the folder with any static server
(e.g. `npx serve .`) and open it in a browser — ES modules do not load
from `file://` in some browsers.

## License

MIT — see [LICENSE](LICENSE).

Made with ❤️ by Guy Grinberg
