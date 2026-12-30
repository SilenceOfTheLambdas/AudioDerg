import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/web",
  outputDir: "test-results",
  use: { baseURL: "http://localhost:1420" },
  webServer: { command: "npm run dev", url: "http://localhost:1420", reuseExistingServer: true },
});
