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

// Longer than one line even on a tablet's composer.
const LONG =
  'This is a long draft to check that the resting pill shows one line only, ' +
  'however wide the screen is, with an ellipsis where the words run out of ' +
  'room before the microphone and the send button at the end of the pill';

/** Drafts typed as a person would: each must rest as exactly one line. */
const DRAFTS: [string, (page: Page) => Promise<void>, string[]][] = [
  ['a long sentence', (page) => page.keyboard.type(LONG), [LONG]],
  [
    'two paragraphs',
    async (page) => {
      await page.keyboard.type('first paragraph');
      await page.keyboard.press('Enter');
      await page.keyboard.type('second paragraph');
    },
    ['first paragraph', 'second paragraph'],
  ],
  [
    'a line break',
    async (page) => {
      await page.keyboard.type('line one');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('line two');
    },
    ['line one', 'line two'],
  ],
  [
    'a list',
    async (page) => {
      await page.keyboard.type('- apples');
      await page.keyboard.press('Enter');
      await page.keyboard.type('pears');
    },
    ['apples', 'pears'],
  ],
  [
    'a leading empty paragraph',
    async (page) => {
      await page.keyboard.press('Enter');
      await page.keyboard.type('after a blank line');
    },
    ['after a blank line'],
  ],
];

for (const [name, type, words] of DRAFTS) {
  test(`the resting pill shows ${name} as exactly one line`, async ({
    page,
  }) => {
    await mockServices(page);
    await page.goto('/?compact');
    const editor = page.getByRole('textbox');
    await editor.tap();
    await type(page);
    await page.touchscreen.tap(195, 24);
    await expect(page.locator('[data-composer-expanded]')).toHaveCount(0);
    // Every line box of the draft's text is wholly inside the pill's visible
    // text area or wholly outside it, exactly one line shows, and the text
    // stops before the mic.
    const measured = await page.evaluate(() => {
      const surface = document.querySelector('[data-agent-composer="chat"]');
      const scroll = surface?.querySelector('[data-composer-scroll]');
      const root = surface?.querySelector<HTMLElement>('[data-lexical-editor]');
      const mic = surface?.querySelector('[aria-label="Start dictation"]');
      if (!surface || !scroll || !root || !mic)
        throw new Error('No resting pill');
      const a = surface.getBoundingClientRect();
      const b = scroll.getBoundingClientRect();
      const top = Math.max(a.top, b.top);
      const bottom = Math.min(a.bottom, b.bottom);
      const lines: DOMRect[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        lines.push(...range.getClientRects());
      }
      const shown = lines.filter((r) => r.height > 0 && r.width > 0);
      const cut = shown
        .filter(
          (r) =>
            (r.top < bottom - 0.5 && r.bottom > bottom + 0.5) ||
            (r.top < top - 0.5 && r.bottom > top + 0.5)
        )
        .map((r) => `${Math.round(r.top)}-${Math.round(r.bottom)}`);
      const visibleLines = new Set(
        shown
          .filter((r) => r.top >= top - 0.5 && r.bottom <= bottom + 0.5)
          .map((r) => Math.round(r.top))
      ).size;
      return {
        cut,
        visibleLines,
        clearOfMic:
          root.getBoundingClientRect().right <=
          mic.getBoundingClientRect().left + 0.5,
        ellipsis: getComputedStyle(root).textOverflow,
        overflowing: root.scrollWidth > root.clientWidth,
      };
    });
    expect({
      cut: measured.cut,
      visibleLines: measured.visibleLines,
      clearOfMic: measured.clearOfMic,
      ellipsis: measured.ellipsis,
    }).toEqual({
      cut: [],
      visibleLines: 1,
      clearOfMic: true,
      ellipsis: 'ellipsis',
    });
    if (name === 'a long sentence') expect(measured.overflowing).toBe(true);

    // Opened, the whole draft is back and still takes typing where tapped.
    await editor.tap();
    await expect(page.locator('[data-composer-expanded]')).toHaveCount(1);
    for (const word of words) await expect(editor).toContainText(word);
    await page.keyboard.type('X');
    await expect(editor).toContainText('X');
    for (const word of words.slice(1)) await expect(editor).toContainText(word);
  });
}
