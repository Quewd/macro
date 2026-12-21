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

test('the resting pill shows a long draft as exactly one line', async ({
  page,
}) => {
  await mockServices(page);
  await page.goto('/?compact');
  await page.getByRole('textbox').tap();
  await page.keyboard.type(
    'This is a long draft to check that the resting pill shows one line only'
  );
  await page.touchscreen.tap(195, 24);
  await expect(page.locator('[data-composer-expanded]')).toHaveCount(0);
  // Every line box of the draft is either wholly inside the pill's visible
  // text area or wholly outside it: no sliver of a second line at the edge.
  const measured = await page.evaluate(() => {
    const surface = document.querySelector('[data-agent-composer="chat"]');
    const scroll = surface?.querySelector('[data-composer-scroll]');
    const editor = surface?.querySelector('[data-lexical-editor]');
    if (!surface || !scroll || !editor) throw new Error('No resting pill');
    const a = surface.getBoundingClientRect();
    const b = scroll.getBoundingClientRect();
    const top = Math.max(a.top, b.top);
    const bottom = Math.min(a.bottom, b.bottom);
    // Line boxes of the text itself, not the paragraphs around it.
    const lines: DOMRect[] = [];
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      lines.push(...range.getClientRects());
    }
    const shown = lines.filter((r) => r.height > 0);
    const cut = shown
      .filter(
        (r) =>
          (r.top < bottom - 0.5 && r.bottom > bottom + 0.5) ||
          (r.top < top - 0.5 && r.bottom > top + 0.5)
      )
      .map(
        (r) =>
          `${Math.round(r.top)}-${Math.round(r.bottom)} vs ${Math.round(top)}-${Math.round(bottom)}`
      );
    const visibleLines = new Set(
      shown
        .filter((r) => r.top >= top - 0.5 && r.bottom <= bottom + 0.5)
        .map((r) => Math.round(r.top))
    ).size;
    return { cut, visibleLines };
  });
  expect(measured).toEqual({ cut: [], visibleLines: 1 });

  // Opened, the whole draft wraps over its lines again.
  await page.getByRole('textbox').tap();
  await expect(page.locator('[data-composer-expanded]')).toHaveCount(1);
  const openLines = await page.evaluate(() => {
    const editor = document.querySelector('[data-lexical-editor]');
    if (!editor) throw new Error('No editor');
    const range = document.createRange();
    range.selectNodeContents(editor);
    return new Set(
      [...range.getClientRects()]
        .filter((r) => r.height > 0 && r.height < 40)
        .map((r) => Math.round(r.top))
    ).size;
  });
  expect(openLines).toBeGreaterThan(1);
});
