import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  timeout: 30_000,
  globalTimeout: 120_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5179",
    channel: "msedge",
    headless: true,
    viewport: { width: 1024, height: 720 },
  },
  webServer: {
    command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5179 --strictPort",
    url: "http://127.0.0.1:5179/tests/browser/scroll-harness.html",
    reuseExistingServer: false,
    timeout: 20_000,
  },
});
