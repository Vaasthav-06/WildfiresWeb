import { defineConfig } from "@playwright/test";

/**
 * Browser tests of the production build against the real backend with stand-ins for every outside service
 * (backend/tests/mock_server.py), so no NASA, Copernicus or weather quota is used. See e2e/README.md.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 12_000 },
  fullyParallel: true,
  workers: 6,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./.next/e2e-results",
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000", channel: "msedge", screenshot: "only-on-failure" },
  projects: [
    { name: "pages", testIgnore: /outage/ },
    // These switch the stand-in services off and on, so they run alone and last.
    { name: "outages", testMatch: /outage/, dependencies: ["pages"], fullyParallel: false },
  ],
});
