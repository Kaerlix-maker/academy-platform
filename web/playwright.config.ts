import { defineConfig } from "@playwright/test";

// End-to-end tests run against a real Supabase project with two test accounts.
// Required env: E2E_TEACHER_EMAIL, E2E_TEACHER_PASSWORD, E2E_STUDENT_EMAIL, E2E_STUDENT_PASSWORD
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    locale: "ar-DZ",
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
