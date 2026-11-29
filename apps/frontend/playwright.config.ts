import { defineConfig, devices } from "@playwright/test"

const ci = Boolean(process.env.CI)

export default defineConfig({
  testDir: "./e2e",
  // A stray test.only must not turn the CI job into a one-test run.
  forbidOnly: ci,
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:3050", trace: ci ? "retain-on-failure" : "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // CI starts both apps here. Locally the dev servers are normally running
  // already and are reused; if they aren't, they are started the same way.
  webServer: [
    {
      command: "pnpm --filter backend start",
      url: "http://localhost:4050/api/docs",
      reuseExistingServer: !ci,
      timeout: 180_000,
    },
    {
      command: "pnpm --filter frontend dev",
      url: "http://localhost:3050",
      reuseExistingServer: !ci,
      timeout: 180_000,
    },
  ],
})
