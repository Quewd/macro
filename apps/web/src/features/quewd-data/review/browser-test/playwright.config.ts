import { defineConfig } from '@playwright/test';

/* See review.browser.e2e.ts for what REVIEW_BASE_URL and REVIEW_CLIP are. */
export default defineConfig({
  testDir: '.',
  testMatch: '*.browser.e2e.ts',
  workers: 1,
  timeout: 60000,
  use: { headless: true, launchOptions: { args: ['--mute-audio'] } },
});
