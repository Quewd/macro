import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const webDirectory = fileURLToPath(new URL('../../../../', import.meta.url));
const port = process.env.EXPLORE_BROWSER_PORT ?? '3057';

export default defineConfig({
  testDir: '.',
  testMatch: '*.browser.e2e.ts',
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    headless: true,
    colorScheme: 'dark',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
          // Default autoplay policy (muted loops must play under it); no sound.
          args: ['--mute-audio'],
        },
      },
    },
  ],
  webServer: {
    command: `QUEWD_DEV_HTTPS=false bunx vite --config src/features/explore/browser-test/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: webDirectory,
    url: `http://127.0.0.1:${port}/src/features/explore/browser-test/explore.html`,
    reuseExistingServer: false,
    timeout: 90000,
  },
});
