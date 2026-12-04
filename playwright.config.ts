import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3055",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium-desktop",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npx next start -p 3055 -H 127.0.0.1",
    url: "http://127.0.0.1:3055",
    reuseExistingServer: false,
    timeout: 90_000,
    env: {
      APP_ENV: "development",
      DATABASE_URL: "pglite://local",
      KONNEXY_ALLOW_DEMO_MODE: "true",
      NEXT_PUBLIC_DEMO_MODE: "true",
      AUTH_SECRET: "playwright-test-secret-with-at-least-32-chars",
    },
  },
});
