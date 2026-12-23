import { test, expect } from "@playwright/test";

// Smoke-level E2E: the game must be playable immediately, feedback must
// appear after a guess, and the stats modal must open in both themes.
// Logic correctness itself is covered by tests/logic.test.js (node:test).

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("loads straight into a playable game (no welcome gate)", async ({ page }) => {
  await expect(page.locator("h1")).toContainText("GuessRush");
  await expect(page.locator("#guessInput")).toBeVisible();
  await expect(page.locator("#submitGuess")).toBeVisible();
  await expect(page.locator("#attemptsLeft")).not.toHaveText("");
  await expect(page.locator("#numberRange")).toContainText("1");
});

test("a valid guess gives feedback and consumes an attempt", async ({ page }) => {
  const before = Number(await page.locator("#attemptsLeft").textContent());
  await page.fill("#guessInput", "50");
  await page.click("#submitGuess");
  await expect(page.locator("#feedbackMessage")).not.toHaveText("");
  await expect(page.locator("#guessHistory")).not.toHaveText("");
  const after = Number(await page.locator("#attemptsLeft").textContent());
  expect(after).toBeLessThan(before);
});

test("invalid input is rejected without consuming an attempt", async ({ page }) => {
  const before = await page.locator("#attemptsLeft").textContent();
  await page.fill("#guessInput", "99999");
  await page.click("#submitGuess");
  await expect(page.locator("#feedbackMessage")).not.toHaveText("");
  await expect(page.locator("#attemptsLeft")).toHaveText(before);
});

test("theme buttons switch the theme", async ({ page }) => {
  await page.click("#themeDark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.click("#themeLight");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("personal stats modal opens and closes", async ({ page }) => {
  await page.click("#openPersonalStats");
  await expect(page.locator("#personalStatsModal")).toBeVisible();
  await page.click("#closePersonalStats");
  await expect(page.locator("#personalStatsModal")).toBeHidden();
});

test("help modal opens with the rules", async ({ page }) => {
  await page.click("#openHelp");
  await expect(page.locator("#helpModal")).toBeVisible();
  await page.click("#closeHelp");
  await expect(page.locator("#helpModal")).toBeHidden();
});
