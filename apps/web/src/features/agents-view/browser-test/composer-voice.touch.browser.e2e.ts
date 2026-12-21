import { expect, type Page, test } from '@playwright/test';

// A fake microphone, so a mic press on the pill starts a real recording session.
test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
    ],
  },
  permissions: ['microphone'],
});

async function mockServices(page: Page) {
  // Never reach a real service; the composer needs none to lay out.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) =>
    route.fulfill({ status: 404, json: {} })
  );
}

// On touch, as on desktop: an empty box offers the mic and Yap's wave; typed
// text swaps the wave for Send and keeps the mic.
for (const [name, path] of [
  ['new conversation (Home)', '/'],
  ['compact accessory (iQ)', '/?compact'],
] as const) {
  test(`${name}: mic and Yap when empty, mic and Send once typed`, async ({
    page,
  }) => {
    await mockServices(page);
    await page.goto(path);
    const mic = page.getByRole('button', { name: 'Start dictation' });
    const yap = page.getByRole('button', { name: 'Yap', exact: true });
    const send = page.getByRole('button', { name: 'Send' });

    await expect(mic).toBeVisible();
    await expect(yap).toBeVisible();
    await expect(send).toHaveCount(0);

    await page.getByRole('textbox').tap();
    await page.keyboard.type('hello');
    await expect(mic).toBeVisible();
    await expect(send).toBeVisible();
    await expect(yap).toHaveCount(0);

    // Cleared again, the wave comes back.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await expect(yap).toBeVisible();
    await expect(mic).toBeVisible();
  });
}

// An open chat's composers start with a draft: mic and Send, then mic and Yap
// once the draft is cleared.
for (const [name, query] of [
  ['chat session', ''],
  ['chat opened as a block', 'block'],
] as const) {
  test(`${name}: mic and Send with a draft, mic and Yap once cleared`, async ({
    page,
  }) => {
    await mockServices(page);
    await page.goto(`/session-composer.html?${query}`);
    const mic = page.getByRole('button', { name: 'Start dictation' });
    const yap = page.getByRole('button', { name: 'Yap', exact: true });
    const send = page.getByRole('button', { name: 'Send' });

    await expect(mic).toBeVisible();
    await expect(send).toBeVisible();
    await expect(yap).toHaveCount(0);

    await page.getByRole('textbox').tap();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await expect(mic).toBeVisible();
    await expect(yap).toBeVisible();
    await expect(send).toHaveCount(0);
  });
}

test.describe('the resting phone pill', () => {
  test('its Send and mic act from rest without opening the composer', async ({
    page,
  }) => {
    await mockServices(page);
    await page.goto('/?compact');
    const pill = page.getByRole('group', { name: 'Voice and send' });
    const expanded = page.locator('[data-composer-expanded]');
    const restAgain = async () => {
      await page.touchscreen.tap(195, 24);
      await expect(expanded).toHaveCount(0);
    };

    await page.getByRole('textbox').tap();
    await page.keyboard.type('hi');
    await restAgain();
    await pill.getByRole('button', { name: 'Send' }).tap();
    // The first send asks once for AI consent; the press reached Send.
    await page.getByRole('button', { name: 'Agree and continue' }).tap();
    await expect(page.getByText('Started iQ: hi')).toHaveCount(1);
    await expect(expanded).toHaveCount(0);
    await expect(
      pill.getByRole('button', { name: 'Yap', exact: true })
    ).toBeVisible();

    // Opened once before, the pill's mic still records instead of opening it.
    await page.getByRole('textbox').tap();
    await restAgain();
    await pill.getByRole('button', { name: 'Start dictation' }).tap();
    await expect(
      page.getByRole('button', { name: 'Cancel dictation' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancel dictation' }).tap();
  });
});
