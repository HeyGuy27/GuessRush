# TODO — GuessRush

Last reality check: 2026-12-23. Items move to **Done** only when they
are in the code and verified (tests, CI, or screenshots), not planned.

## 🔜 Open

### Product / UX
- [ ] Sound effects (victory, button, achievement unlock, mute/volume)
- [ ] Data export/import for stats & achievements
- [ ] High-contrast theme option
- [ ] Service worker / PWA install + offline support
- [ ] More game modes (time attack, puzzle, story, infinite)
- [ ] Multiplayer, leaderboards, tournaments, chat (needs a backend)

### Quality
- [ ] Accessibility audit with a screen reader (keyboard + ARIA are in;
      contrast and reduced-motion are handled in CSS)
- [ ] Cross-browser check beyond Chromium (Firefox/Safari)
- [ ] TypeScript or JSDoc types for game state, achievements, stats
- [ ] Contribution guidelines, code of conduct, issue/PR templates

## ✅ Done

### Gameplay & feedback
- [x] 11 modes: Classic, Chaos, Math, Daily Challenge, Streak, Reverse,
      Blitz, Sudden Death, Break the Bot, Double Chaos, Practice
- [x] Instant play — no welcome gate; name asked only after first win
- [x] Relative heat tiers (≤2/5/12/25/45% of range) + higher/lower
- [x] Attempts scale with range (binary-search needs + shrinking slack)
- [x] Daily Challenge: UTC-seeded secret, one scored game/day,
      Wordle-style emoji share that never reveals the number
- [x] Scoring: 1000 base, −50/guess, −2/sec, −100 hint, difficulty
      multiplier, floor 0; Practice earns no score/achievements
- [x] Tiered achievements (Bronze→Platinum, highest tier wins),
      secret Game Master, unlock toasts above end-game modals
- [x] Easter eggs (11) with Discoveries gallery tab + toast system
- [x] Timers (Chaos/Double Chaos/Blitz) start after first valid guess;
      game over only when attempts run out, never on invalid input
- [x] Keyboard shortcuts without Ctrl combos (Enter, Esc, ?, H, T, 1–4)

### UI / CSS
- [x] Four themes (Light, Dark, Neon, Pastel) with AA-checked contrast,
      incl. stats modal and Pastel reset buttons in light themes
- [x] Mobile: game area first, mode/difficulty cards below
- [x] Empty feedback/history/explanation bars hidden until they have content
- [x] Stats modal: static card borders (rotating frames removed),
      tabs scroll instead of wrapping, one sane modal width
- [x] `prefers-reduced-motion` honored; decorative infinite animations
      removed (finite celebrations only, loading spinner excepted)
- [x] `prefers-color-scheme` default before a theme is chosen
- [x] No external background image (local CSS gradient, was Unsplash)
- [x] Dead CSS pruned (~95 rules for unused classes); single organized
      stylesheet kept deliberately instead of splitting
- [x] Social preview card `docs/og.png` (1200×630)
- [x] canvas-confetti vendored locally (`docs/vendor/`, ISC) — no CDN

### Tests, CI, docs
- [x] Unit tests (`node:test`, `tests/logic.test.js`): scoring,
      validation, daily determinism, storage round-trips, tiers
- [x] Playwright E2E smoke tests (`tests/e2e.spec.js`, desktop+mobile)
- [x] ESLint flat config (`eslint.config.js`), lenient bug-focused rules
- [x] GitHub Actions CI: unit+lint job and Playwright job on push/PR
- [x] README: accurate rules/attempts/shortcuts/share docs, technical
      decisions & lessons learned, screenshots
- [x] localStorage persistence with Set/Infinity-safe serialization
