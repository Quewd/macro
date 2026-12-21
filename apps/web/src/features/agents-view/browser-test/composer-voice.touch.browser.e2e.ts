import { expect, type Page, test } from '@playwright/test';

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
