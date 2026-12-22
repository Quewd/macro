import { expect, type Page, test } from '@playwright/test';

const shots = process.env.YAP_SCREENSHOT_DIR;

async function openComposer(page: Page) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (
      url.hostname === 'localhost' &&
      !url.pathname.startsWith('/__macro_dev/')
    ) {
      await route.continue();
    } else {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"responses":[]}',
      });
    }
  });
  await page.routeWebSocket('**/*', (socket) => socket.close());
  await page.goto('/src/features/channel/Input/browser-test/draft.html', {
    timeout: 300_000,
  });
  await expect(page.locator('[data-markdown-editable]')).toBeAttached({
    timeout: 300_000,
  });
}

// Eric (12-19): "Yap on every chat I was on with people". DMs and channels
// on a phone offer the mic (dictate or voice memo) and the Yap wave.
test('a phone chat offers the mic and Yap', async ({ browser }) => {
  test.setTimeout(400_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await openComposer(page);
  await page.locator('[data-markdown-editable]').tap();

  await expect(page.getByRole('button', { name: 'Yap' })).toBeVisible();
  // The mic: a menu (dictate or voice memo) where memos are on, else dictate.
  await expect(
    page.getByRole('button', { name: /^(Dictate or record|Start dictation)$/ })
  ).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/phone-chat-voice.png` });
  await context.close();
});
