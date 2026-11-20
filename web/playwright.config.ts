import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: [
    {
      command: ".venv/bin/uvicorn app.main:app --port 8100",
      cwd: "../grader",
      url: "http://127.0.0.1:8100/health",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        GRADER_TIER: "fallback",
        PROMPT_VERSION: "v1",
        GRADER_FAIL_RATE: "0",
        ANTHROPIC_API_KEY: "",
      },
    },
    {
      command: "npm run e2e:server",
      url: "http://127.0.0.1:3100/api/health",
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        GRADER_TIER: "fallback",
        PROMPT_VERSION: "v1",
        GRADER_URL: "http://127.0.0.1:8100",
      },
    },
  ],
});
