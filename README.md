# 🎮 GuessRush

An interactive number-guessing game with 11 modes, tiered achievements,
player stats and four themes — plain HTML/CSS/JavaScript, no build step.

## 👉 [Play Now](https://heyguy27.github.io/GuessRush/)

![GuessRush home screen (dark theme)](docs/screenshot-home.png)

| Light theme | Mobile |
| --- | --- |
| ![Light theme](docs/screenshot-light.png) | ![Mobile layout](docs/screenshot-mobile.png) |

## How to play

You play immediately — no sign-up, no welcome gate. Guess the secret
number before your attempts run out. After each guess you get a
**relative heat tier** (🔥 Burning ≤2% of the range, ♨️ Hot ≤5%,
🌡️ Warm ≤12%, 💨 Cool ≤25%, 🧊 Cold ≤45%, ❄️ Freezing beyond) plus
**higher/lower**, so feedback means the same in 1–100 and 1–1000.
Attempts scale with the range: binary search needs 7 guesses for
1–100 and 10 for 1–1000, and easier difficulties add spare guesses.
The **Hint!** button narrows the range around the secret; each hint
narrows further. Full rules, scoring and an optional tutorial live
behind the **?** button; your name is only asked after your first win.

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
| 📅 Daily Challenge | Same secret for every player: fixed 1–100, 8 attempts, seeded by the UTC date — difficulty does not affect it (the selector is hidden). One scored game per UTC day, with a Wordle-style emoji share trail that never reveals the number. |
| 🔥 Streak | Win 12 rounds in a row; each win grows the range by 50 (1–100 → 1–650) and spare attempts shrink. |
| 🔄 Reverse | Heat tiers are inverted; higher/lower stays truthful. |
| ⚡ Blitz | 30-second countdown, starting after your first valid guess. |
| 💀 Sudden Death | One guess only. |
| 🧠 Break the Bot | Take turns guessing against the bot; unlimited attempts, first to find the number wins. |
| 🌀 Double Chaos | Range and secret number both change every 15 seconds (countdown starts after your first valid guess). |
| 🧩 Practice | Unlimited attempts, no timer, no score/achievements. |

Classic and Daily are featured up top; the other nine modes are
cards with a one-line explanation each.

**Difficulties** (where they apply): Easy 1–100 / 10 attempts,
Medium 1–250 / 10, Hard 1–500 / 10, Chaos 1–1000 / 10 — attempts
track binary-search needs (7/8/9/10) with shrinking slack (+3/+2/+1/+0).
Streak and Daily ignore difficulty; Double Chaos uses wider ranges
(1–200 / 11, 1–400 / 10, 1–600 / 10, 1–1000 / 10).

## Achievements & stats

Tiered achievements (Bronze → Platinum, highest qualifying tier wins)
for speed, range, hints, streaks, bot wins, daily wins and more —
including the secret **Game Master**, which requires every other
achievement. Progress, personal bests, daily streaks, XP/rank and
hidden discoveries are tracked in `localStorage`.

Themes: Light, Dark, Neon, Pastel. Keyboard (no Ctrl combos, so
nothing collides with the browser): Enter submits a guess, Esc
clears the input, **?** opens help, **H** uses a hint, **T** cycles
the theme, **1–4** pick a theme outside the guess box. Resetting
stats/achievements lives in **Settings (⚙️)**, behind a confirmation.

## Tech

- Vanilla HTML5/CSS3/JavaScript (ES modules), no framework or bundler
- `logic.js` — pure, browser-safe game logic (scoring, strict input
  validation, daily seed, achievement tiers, state cloning/serialization)
- `gameLogic.js`, `state.js`, `ui.js`, `achievements.js`,
  `statsManager.js`, `storage.js`, `welcome.js`, `easterEggs.js`,
  `config.js`, `difficulty.js` — game flow, state, rendering and support
- `localStorage` persistence (Set/Infinity-safe serialization)
- canvas-confetti 1.6.0 **vendored locally** in
  `docs/vendor/canvas-confetti-1.6.0.js` (ISC, license alongside it) —
  no CDN request, works offline, nothing to pin with SRI. If it is ever
  loaded from a CDN again, use the exact published file with
  `integrity="sha384-qmDHVszK26iWDlfhGzXz71t2qRopa/FvIuOkCTJJT4QRkIZf9h+OiJZzco9XtgPX"`
  (jsDelivr's dynamically-minified files must not be SRI-pinned).
- One stylesheet (`style.css`), organized in commented sections; the
  page background is a local CSS gradient — no external images.
- Social preview card at `docs/og.png` (1200×630).

## Tests

```bash
npm test          # unit tests — no dependencies to install
npm install       # dev tools only (ESLint + Playwright)
npm run lint      # ESLint flat config (eslint.config.js)
npm run test:e2e  # Playwright smoke tests, desktop + mobile viewports
```

`npm test` runs the `node:test` suite in `tests/` (scoring, validation,
daily determinism, state/storage round-trips, achievement tiers).
`tests/e2e.spec.js` checks the game is playable immediately, feedback
and attempt counting work, invalid input is rejected, and the theme,
stats and help UI open and close. CI
(`.github/workflows/ci.yml`) runs unit tests + lint in one job and the
Playwright suite (Chromium) in another, on every push and pull request.
The game itself still has zero runtime dependencies and no build step.

To run locally, serve the folder with any static server
(e.g. `npx serve .`) and open it in a browser — ES modules do not load
from `file://` in some browsers.

## Technical decisions & lessons learned

- **No build step, on purpose.** Plain ES modules served as-is by
  GitHub Pages: what you read in the repo is exactly what runs. The
  cost is discipline — pure logic lives in `logic.js` so it can be
  unit-tested in Node without a DOM.
- **Attempts scale with information, not vibes.** Binary search needs
  ⌈log₂(range)⌉ guesses (7 for 1–100, 10 for 1–1000); difficulties add
  shrinking slack (+3/+2/+1/+0) instead of a flat attempt count that
  made Hard mathematically unfair.
- **Feedback must mean the same in every range.** Heat tiers are
  relative (≤2%/5%/12%/25%/45% of the range), so "Hot" in 1–1000 is
  as informative as "Hot" in 1–100. Absolute distance thresholds
  silently broke that.
- **Daily Challenge is deterministic, not stored.** The secret is
  seeded from the UTC date, so every player gets the same number with
  no backend; the share trail shows heat/direction emoji only, never
  the number, so sharing can't spoil it.
- **localStorage is a schema, treat it like one.** Sets and Infinity
  don't survive `JSON.stringify`; serialization is explicit and
  round-trip tested, and stats merge defensively so old saves don't
  crash new code.
- **CSS grows by accretion — prune it.** The stats modal accumulated
  five competing width overrides, rotating conic-gradient frames that
  crossed card boundaries, and ~95 rules for classes no markup used
  anymore. Dead-selector audits (grep the class in HTML/JS before
  deleting) and one final organized section beat splitting the file:
  a single stylesheet avoids `@import` waterfalls and load-order bugs.
- **Motion and contrast are features.** Infinite decorative animations
  were removed (finite celebrations only), `prefers-reduced-motion`
  is honored, and theme colors are checked for WCAG AA — Pastel's
  accent pink on white text failed badly and needed a darker danger
  color. Light themes must restyle *every* dark-glass component, or
  the stats modal mixes both.
- **Verify claims before publishing them.** Attempt counts, scoring
  and shortcut docs in this README are checked against the code;
  earlier drafts promised Ctrl-key shortcuts that collided with the
  browser and were never shipped.

## License

MIT — see [LICENSE](LICENSE).

Made with ❤️ by Guy Grinberg
