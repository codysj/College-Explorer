import { defineConfig, devices } from "@playwright/test";

// `unit` calls pure functions and opens no page, so it skips the web server and takes a second or two.
const unitOnly = process.argv.includes("--project=unit");

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://127.0.0.1:3000", trace: "on-first-retry" },
  // End-to-end tests use the real API on http://127.0.0.1:8000 (docs/decisions.md D14). Start it first.
  webServer: unitOnly
    ? undefined
    : {
        // CI has just built the app, so it tests what would ship.
        command: `npm run ${process.env.CI ? "start" : "dev"} -- --hostname 127.0.0.1 --port 3000`,
        url: "http://127.0.0.1:3000",
        reuseExistingServer: true,
        timeout: 120_000,
      },
  projects: [
    { name: "unit", testDir: "./tests/unit" },
    { name: "chromium", testIgnore: "unit/**", use: { ...devices["Desktop Chrome"] } },
  ],
});
