import { defineConfig } from "@playwright/test";

/**
 * Browser regression tests (Playwright). Kept separate from Vitest:
 * - Vitest runs `src/**\/*.test.{ts,tsx}` in jsdom (no layout engine).
 * - Playwright runs `e2e/**\/*.spec.ts` in a real browser and measures rendered geometry.
 *
 * Every `/api/v1/*` call is answered from fixtures in `e2e/fixtures`, so no backend, database,
 * account or credentials are needed — only the Next.js app. See README "Browser regression tests".
 *
 * Environment (all optional):
 *   E2E_BASE_URL         app URL (default http://localhost:3000)
 *   E2E_BROWSER          "chrome" (default: the locally installed Google Chrome, nothing to download)
 *                        or "chromium" (Playwright's bundled browser; `npx playwright install chromium`)
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const useBundledChromium = process.env.E2E_BROWSER === "chromium";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    ...(useBundledChromium ? {} : { channel: "chrome" }),
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Reuses a server already running at E2E_BASE_URL (e.g. `npm run dev`); otherwise serves the
  // production build (`npm run build` first) on that URL's port.
  webServer: {
    command: `npx next start -p ${new URL(baseURL).port || "3000"}`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
