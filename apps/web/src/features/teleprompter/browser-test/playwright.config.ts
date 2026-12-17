import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const directory = fileURLToPath(new URL('.', import.meta.url));
const web = fileURLToPath(new URL('../../../../', import.meta.url));
const port = Number(process.env.TELEPROMPTER_BROWSER_PORT ?? 3561);
export default defineConfig({
  testDir: directory,
  testMatch: 'teleprompter.browser.e2e.ts',
  outputDir: `${directory}/test-results`,
  timeout: 45_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      // A made-up camera and microphone: no real one is ever opened.
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--mute-audio',
        // Draw with the graphics card as the real Mac does: without it the
        // camera picture halves the frame rate of everything else.
        ...(process.platform === 'darwin'
          ? ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist']
          : []),
      ],
    },
  },
  webServer: {
    command: `bunx vite --config src/features/teleprompter/browser-test/vite.config.ts --port ${port}`,
    cwd: web,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'phone',
      testMatch: 'phone.browser.e2e.ts',
      use: {
        ...devices['iPhone 13'],
        defaultBrowserType: 'chromium',
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
