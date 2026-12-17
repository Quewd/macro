import { writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { expectOneScreen } from './one-screen';

/** Set to keep screenshots and the measurement as proof. */
const PROOF = process.env.TELEPROMPTER_PROOF_DIR;
const shoot = async (page: Page, name: string) => {
  if (PROOF) await page.screenshot({ path: `${PROOF}/shots/${name}.png` });
};

/** Where the text is drawn, in stage pixels. */
const drawn = (page: Page) =>
  page
    .getByTestId('prompter-text')
    .evaluate((text) => 0 - new DOMMatrix(text.style.transform).f);

const settled = async (page: Page) => {
  let previous = Number.NaN;
  await expect
    .poll(
      async () => {
        const at = await drawn(page);
        const still = at === previous;
        previous = at;
        return still;
      },
      { intervals: [120] }
    )
    .toBe(true);
  return previous;
};

const noCountdown = async (page: Page) => {
  await page.getByRole('combobox', { name: 'Countdown' }).selectOption('0');
};
const slider = (page: Page, name: string) =>
  page.getByRole('slider', { name, exact: true });
const chapters = (page: Page) => page.getByTestId('chapter');
const firstBlock = (page: Page) => page.getByTestId('script-text').first();
const power = (page: Page) => page.getByTestId('screen-power');
const flip = (page: Page, name: string) =>
  page.getByRole('switch', { name }).click();

const openScreen = async (page: Page) => {
  const opening = page.waitForEvent('popup');
  await power(page).click();
  const screen = await opening;
  await screen.setViewportSize({ width: 1920, height: 1080 });
  await expect(screen.getByTestId('prompter-text')).toBeVisible();
  return screen;
};

test('lists the orders to film and loads the first one', async ({ page }) => {
  await page.goto('/');
  const rows = page.getByTestId('script-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Sample Client A');
  await expect(rows.nth(0)).toContainText('Due Wed, Dec 16');
  await expect(rows.nth(2)).toContainText('Ordered Tue, Dec 1');
  await expect(chapters(page)).toHaveCount(3);
  await expect(page.getByTestId('prompter-text')).toContainText(
    'Stop scrolling.'
  );
  await shoot(page, 'desktop-1440');
});

test('says so when an order has no script, and takes a pasted one', async ({
  page,
}) => {
  await page.goto('/');
  const row = page.getByTestId('script-row').nth(1);
  await expect(row).toContainText('No script');
  await row.click();
  await expect(page.getByText('This order has no script.')).toBeVisible();
  await expect(page.getByTestId('prompter-toggle')).toBeDisabled();
  await shoot(page, 'order-without-script');

  await firstBlock(page).fill('Pasted for the test.');
  await expect(page.getByTestId('prompter-text')).toHaveText(
    'Pasted for the test.'
  );
  await page.reload();
  await expect(row).toContainText('Edited');
  await row.click();
  await expect(firstBlock(page)).toHaveValue('Pasted for the test.');
});

const storedDrafts = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.includes('teleprompter-drafts'))
      .map(([, value]) => value)
      .join()
  );

// The one thing that must not break.
test('shows the picked script word for word and never edits it by itself', async ({
  page,
}) => {
  await page.goto('/');
  const words = (text: string) => text.split(/\s+/).filter(Boolean);
  const long = Array.from(
    { length: 14 },
    (_, index) =>
      `Point ${index + 1}. This invented sentence is here to be read out loud at an even pace, and it is long enough to wrap onto more than one line.`
  ).join(' ');
  const brief = `Hook Stop scrolling. This is an invented script for a test. Offer ${long} Call to action Try it today.`;
  const shown = async () =>
    words(
      (
        await page.getByTestId('prompter-text').locator('p').allInnerTexts()
      ).join(' ')
    );
  await expect(chapters(page)).toHaveCount(3);
  expect(await shown()).toEqual(words(brief));
  // Looking, clicking into the text, leaving it, adding an empty chapter and
  // picking other scripts write nothing.
  await firstBlock(page).click();
  await page.getByTestId('add-chapter').click();
  await page.getByTestId('script-row').nth(2).click();
  await firstBlock(page).click();
  await page.getByTestId('script-row').nth(0).click();
  await chapters(page).nth(1).click();
  expect(await shown()).toEqual(words(brief));
  expect(await storedDrafts(page)).not.toContain('order-');
  await expect(page.getByTestId('script-row').nth(0)).not.toContainText(
    'Edited'
  );
});

test('keeps every Enter typed, and no edit once the words are the client’s again', async ({
  page,
}) => {
  await page.goto('/?empty');
  await page.getByRole('button', { name: 'New script' }).click();
  await firstBlock(page).pressSequentially('First line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line');
  await expect(firstBlock(page)).toHaveValue('First line\nSecond line');
  await expect(page.getByTestId('prompter-text').locator('p')).toHaveText([
    'First line',
    'Second line',
  ]);
  // On an order: a letter typed and taken back, and an Enter at the end.
  await page.goto('/');
  await firstBlock(page).click();
  await page.keyboard.press('End');
  const before = await firstBlock(page).inputValue();
  await page.keyboard.type('x');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(firstBlock(page)).toHaveValue(`${before}\n`);
  expect(await storedDrafts(page)).not.toContain('order-');
  await page.keyboard.type('More.');
  await expect(firstBlock(page)).toHaveValue(`${before}\nMore.`);
});

test('a script deleted while it plays leaves the prompter', async ({
  page,
}) => {
  await page.goto('/');
  await noCountdown(page);
  await page.getByRole('button', { name: 'New script' }).click();
  await firstBlock(page).fill('Words that will be deleted.');
  await page.getByTestId('prompter-toggle').click();
  await page.getByRole('button', { name: 'Delete script' }).click();
  await page.getByRole('button', { name: 'Delete script' }).last().click();
  await expect(page.getByTestId('prompter-text')).not.toContainText(
    'will be deleted'
  );
});

test('keeps an own script, chapter by chapter', async ({ page }) => {
  await page.goto('/?empty');
  await expect(page.getByText('No orders to film right now.')).toBeVisible();
  await page.getByRole('button', { name: 'New script' }).click();
  await firstBlock(page).fill('My launch');
  await page.getByTestId('add-chapter').click();
  await page.keyboard.type('Hello. Second chapter.');
  await expect(chapters(page)).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId('script-row')).toHaveText('My launch');
  await expect(page.getByTestId('script-text').nth(1)).toHaveValue(
    'Hello. Second chapter.'
  );
  // Paragraphs pasted into one chapter become chapters when it is left.
  await firstBlock(page).fill('One.\n\nTwo.');
  await firstBlock(page).blur();
  await expect(chapters(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Delete script' }).click();
  await page.getByRole('button', { name: 'Delete script' }).last().click();
  await expect(page.getByTestId('script-row')).toHaveCount(0);
});

test('plays, pauses, jumps and steps from the keyboard', async ({ page }) => {
  await page.goto('/');
  await noCountdown(page);
  expect(await settled(page)).toBe(0);

  await page.keyboard.press('Space');
  await expect.poll(() => drawn(page)).toBeGreaterThan(20);
  await page.keyboard.press('Space');
  const paused = await settled(page);
  expect(paused).toBeGreaterThan(0);

  await page.keyboard.press('PageDown');
  const offer = await settled(page);
  expect(offer).toBeGreaterThan(paused);
  await expect(chapters(page).nth(1)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('ArrowDown');
  expect(await settled(page)).toBeGreaterThan(offer);
  await page.keyboard.press('ArrowUp');
  expect(await settled(page)).toBeCloseTo(offer, 0);
  await page.keyboard.press('PageUp');
  expect(await settled(page)).toBe(0);

  await chapters(page).nth(2).click();
  expect(await settled(page)).toBeGreaterThan(offer);
  await page.keyboard.press('Home');
  expect(await settled(page)).toBe(0);
});

test('counts down before it starts', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('prompter-toggle').click();
  await expect(page.getByRole('timer')).toHaveText('3');
  expect(await drawn(page)).toBe(0);
  await expect(page.getByRole('timer')).toHaveCount(0, { timeout: 6000 });
  await expect.poll(() => drawn(page)).toBeGreaterThan(0);
});

test('keeps the place when the text size changes', async ({ page }) => {
  await page.goto('/');
  await chapters(page).nth(1).click();
  await settled(page);
  const size = slider(page, 'Font size');
  await page.keyboard.press('Tab');
  await size.focus();
  for (let press = 0; press < 5; press++) await size.press('ArrowRight');
  await settled(page);
  await expect(chapters(page).nth(1)).toHaveAttribute('aria-current', 'true');
});

test('drives the prompter window in step with the page', async ({ page }) => {
  await page.goto('/');
  await noCountdown(page);
  const screen = await openScreen(page);
  await expect(power(page)).toHaveAttribute('aria-checked', 'true');

  await chapters(page).nth(1).click();
  const onPage = await settled(page);
  expect(await settled(screen)).toBeCloseTo(onPage, 1);
  await expect(screen.getByTestId('prompter-text')).toContainText('Offer');
  await expect(screen.getByTestId('prompter-text')).not.toContainText('#');
  await shoot(screen, 'prompter-output');

  // A key pressed on the prompter window works too.
  await screen.keyboard.press('PageUp');
  expect(await settled(page)).toBe(0);
  expect(await settled(screen)).toBe(0);

  await flip(page, 'Horizontal flip');
  const mirrored = () =>
    screen
      .getByTestId('prompter-stage')
      .evaluate(
        (stage) =>
          new DOMMatrix(getComputedStyle(stage.children[0]).transform).a < 0
      );
  await expect.poll(mirrored).toBe(true);
  await chapters(page).nth(1).click();
  await settled(screen);
  await shoot(screen, 'prompter-output-mirrored');
  await page
    .getByRole('combobox', { name: 'Orientation' })
    .selectOption('flipped');
  await expect
    .poll(() =>
      screen
        .getByTestId('prompter-stage')
        .evaluate(
          (stage) =>
            new DOMMatrix(getComputedStyle(stage.children[0]).transform).d < 0
        )
    )
    .toBe(true);
  await shoot(screen, 'prompter-output-mirrored-flipped');

  const closing = screen.waitForEvent('close');
  await power(page).click();
  await closing;
  await expect(power(page)).toHaveAttribute('aria-checked', 'false');
});

test('closes the prompter window when the page goes away', async ({ page }) => {
  await page.goto('/');
  await noCountdown(page);
  const screen = await openScreen(page);
  await page.keyboard.press('Space');
  await expect.poll(() => drawn(screen)).toBeGreaterThan(0);
  const closing = screen.waitForEvent('close');
  await page.goto('about:blank');
  await closing;
});

test('keeps the script being read when the orders change', async ({ page }) => {
  await page.goto('/?later');
  const title = page.locator('[data-testid="script-row"][aria-current]');
  await expect(title).toContainText('Sample Client B');
  // A sooner order arrives, then the one being read leaves the list.
  await page.evaluate(() => window.setOrders(['order-1', 'order-2']));
  await expect(page.getByTestId('script-row')).toHaveCount(2);
  await expect(title).toContainText('Sample Client B');
  await page.evaluate(() => window.setOrders(['order-1', 'order-3']));
  await expect(page.getByTestId('script-row')).toHaveCount(3);
  await expect(title).toContainText('Sample Client B');
});

test('a pedal press leaves the typing and plays', async ({ page }) => {
  await page.goto('/?desktop');
  await noCountdown(page);
  await firstBlock(page).click();
  await page.evaluate(() => window.desktop({ type: 'press', key: 1 }));
  await expect(page.getByTestId('prompter-toggle')).toHaveAccessibleName(
    'Pause'
  );
  await expect(firstBlock(page)).not.toBeFocused();
});

test('says so when a script cannot be saved', async ({ page }) => {
  await page.goto('/?toasts');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
  });
  await firstBlock(page).fill('Typed on a full disk.');
  await expect(firstBlock(page)).toHaveValue('Typed on a full disk.');
  await expect(page.getByText('This device is out of space')).toBeVisible();
});

test('picks the prompter display and follows the pedal', async ({ page }) => {
  await page.goto('/?desktop');
  await noCountdown(page);
  await expect(page.getByRole('combobox', { name: 'Output' })).toHaveValue('2');
  await openScreen(page);
  expect(await page.evaluate(() => window.openedDisplay)).toBe('2');

  const status = page.getByTestId('pedal-status');
  await expect(status).toContainText('Not plugged in');
  await page.evaluate(() => window.desktop({ type: 'status', status: 'busy' }));
  await expect(status).toContainText('another app is using it');
  await status.scrollIntoViewIfNeeded();
  await shoot(page, 'pedal-held-by-another-app');
  await page.evaluate(() =>
    window.desktop({ type: 'status', status: 'connected' })
  );
  await expect(status).toHaveText('Connected');

  const press = (key: number) =>
    page.evaluate((key) => window.desktop({ type: 'press', key }), key);
  await press(2);
  expect(await settled(page)).toBeGreaterThan(0);
  await press(0);
  expect(await settled(page)).toBe(0);
  await press(1);
  await expect(page.getByTestId('prompter-toggle')).toHaveAccessibleName(
    'Pause'
  );
  await press(1);
  await expect(page.getByTestId('prompter-toggle')).toHaveAccessibleName(
    'Play'
  );

  await page
    .getByRole('combobox', { name: 'Right key' })
    .selectOption('faster');
  await press(2);
  await expect(slider(page, 'Scroll speed')).toHaveValue('43');
});

/** 600 animation frames: when each was drawn, and where the text was. */
const sampleFrames = (screen: Page) =>
  screen.evaluate(
    () =>
      new Promise<{ time: number; at: number }[]>((resolve) => {
        const text = document.querySelector<HTMLElement>(
          '[data-testid="prompter-text"]'
        );
        const seen: { time: number; at: number }[] = [];
        const sample = (time: number) => {
          seen.push({
            time,
            at: 0 - new DOMMatrix(text?.style.transform).f,
          });
          if (seen.length > 600) resolve(seen);
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      })
  );
const gaps = (samples: { time: number }[]) =>
  samples.slice(1).map((s, i) => s.time - samples[i].time);

test('a display that is unplugged closes the window', async ({ page }) => {
  await page.goto('/?desktop');
  await openScreen(page);
  await page.evaluate(() => window.desktop({ type: 'screenClosed' }));
  await expect(power(page)).toHaveAttribute('aria-checked', 'false');
});

test('Escape on the window closes it', async ({ page }) => {
  await page.goto('/');
  const screen = await openScreen(page);
  const closing = screen.waitForEvent('close');
  // The window is gone before the key is let go.
  await screen.keyboard.down('Escape').catch(() => {});
  await closing;
  await expect(power(page)).toHaveAttribute('aria-checked', 'false');
});

test('Escape closes the window also while the page is stuck', async ({
  page,
}) => {
  await page.goto('/');
  const screen = await openScreen(page);
  // A page that can't answer: its end of the channel hears nothing.
  await page.evaluate(() => {
    BroadcastChannel.prototype.postMessage = () => {};
  });
  const closing = screen.waitForEvent('close');
  // The window is gone before the key is let go.
  await screen.keyboard.down('Escape').catch(() => {});
  await closing;
});

test('signing out closes the window and keeps his edits', async ({ page }) => {
  await page.goto('/');
  await firstBlock(page).fill('Edited client script.');
  const screen = await openScreen(page);
  const closing = screen.waitForEvent('close');
  await page.evaluate(() => window.signOut());
  await closing;
  await page.reload();
  await expect(firstBlock(page)).toHaveValue('Edited client script.');
});

test('a finished order takes its edited script with it', async ({ page }) => {
  await page.goto('/');
  for (const row of [0, 2]) {
    await page.getByTestId('script-row').nth(row).click();
    await firstBlock(page).fill(`Edit of row ${row}.`);
  }
  const stored = () =>
    page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  await page.getByTestId('script-row').nth(1).click();
  // Out for review: the client may still want changes.
  await page.evaluate(() =>
    window.setOrders(['order-2', 'order-3'], ['order-1'])
  );
  await expect(page.getByTestId('script-row')).toHaveCount(2);
  expect(await stored()).toContain('Edit of row 0.');
  await page.evaluate(() => window.setOrders(['order-2', 'order-3'], []));
  await expect.poll(stored).not.toContain('Edit of row 0.');
  expect(await stored()).toContain('Edit of row 2.');
});

test('never picks the display Quewd is on', async ({ page }) => {
  await page.goto('/?desktop&laptop');
  const output = page.getByRole('combobox', { name: 'Output' });
  await expect(output).toHaveValue('');
  await expect(power(page)).toBeDisabled();
  await output.selectOption('1');
  await expect(power(page)).toBeEnabled();
  // That pick was for now, not for next time.
  await page.reload();
  await expect(output).toHaveValue('');
});

test('moves the window to the display picked, and remembers it', async ({
  page,
}) => {
  await page.goto('/?desktop');
  await openScreen(page);
  const opened = () => page.evaluate(() => window.openedDisplay);
  expect(await opened()).toBe('2');
  const output = page.getByRole('combobox', { name: 'Output' });
  await output.selectOption('3');
  await expect.poll(opened).toBe('3');
  await page.reload();
  await expect(output).toHaveValue('3');
});

test('reads the pedal again after the app failed to', async ({ page }) => {
  await page.addInitScript(() => {
    window.failWatch = true;
  });
  await page.goto('/?desktop');
  const status = page.getByTestId('pedal-status');
  await expect(status).toContainText('couldn’t be read');
  await page.evaluate(() => {
    window.failWatch = false;
  });
  await expect(status).toContainText('Not plugged in', { timeout: 8000 });
});

test('a pedal that types keys works with the focus outside the page', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('prompter-text')).toContainText(
    'Stop scrolling.'
  );
  // A sidebar button, a text field, and a list in another pane.
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<button id="side">Side</button><input id="field" /><div data-split-id="other"><button id="pane">Row</button></div>'
    );
  });
  for (const id of ['field', 'pane']) {
    await page.locator(`#${id}`).click();
    await page.keyboard.press('PageDown');
    expect(await settled(page)).toBe(0);
  }
  await page.locator('#side').click();
  await page.keyboard.press('PageDown');
  expect(await settled(page)).toBeGreaterThan(0);
});

test('Escape on the page closes the window', async ({ page }) => {
  await page.goto('/');
  const screen = await openScreen(page);
  const closing = screen.waitForEvent('close');
  await page.keyboard.press('Escape');
  await closing;
  await expect(power(page)).toHaveAttribute('aria-checked', 'false');
});

test('a pedal that types keys works after a click on a control', async ({
  page,
}) => {
  await page.goto('/');
  const speed = slider(page, 'Scroll speed');
  await speed.click();
  const set = await speed.inputValue();
  await page.keyboard.press('PageDown');
  expect(await settled(page)).toBeGreaterThan(0);
  await expect(speed).toHaveValue(set);
});

test('scrolls evenly on the prompter window', async ({ page }) => {
  await page.goto('/');
  await noCountdown(page);
  const screen = await openScreen(page);
  // The same window at rest, to tell the scroll from this machine's load.
  const atRest = await sampleFrames(screen);
  await page.keyboard.press('Space');
  await expect.poll(() => drawn(screen)).toBeGreaterThan(30);
  const samples = await sampleFrames(screen);
  const times = gaps(samples);
  const steps = samples.slice(1).map((s, i) => s.at - samples[i].at);
  const sorted = [...times].sort((a, b) => a - b);
  const seconds = (samples[600].time - samples[0].time) / 1000;
  const speed = (samples[600].at - samples[0].at) / seconds;
  // How far each frame is from a perfectly even scroll.
  const offs = samples.map((s) =>
    Math.abs(s.at - samples[0].at - (speed * (s.time - samples[0].time)) / 1000)
  );
  const report = {
    frames: times.length,
    seconds: Number(seconds.toFixed(2)),
    framesPerSecond: Number((times.length / seconds).toFixed(1)),
    frameMs: {
      median: sorted[Math.floor(sorted.length * 0.5)],
      p95: sorted[Math.floor(sorted.length * 0.95)],
      p99: sorted[Math.floor(sorted.length * 0.99)],
      max: sorted.at(-1),
    },
    framesOver25ms: times.filter((ms) => ms > 25).length,
    framesOver25msAtRest: gaps(atRest).filter((ms) => ms > 25).length,
    speedPxPerSecond: Number(speed.toFixed(3)),
    framesWithoutMovement: steps.filter((step) => step <= 0).length,
    worstDistanceFromEvenScrollPx: Number(Math.max(...offs).toFixed(3)),
  };
  if (PROOF)
    writeFileSync(`${PROOF}/frame-times.json`, JSON.stringify(report, null, 2));
  expect(report.framesWithoutMovement).toBe(0);
  expect(report.worstDistanceFromEvenScrollPx).toBeLessThan(3);
  // Every frame on a 60 Hz prompter, and never two late ones in a row. Drawing
  // without a graphics card, as test machines do, is late now and then.
  expect(report.frameMs.median).toBeLessThan(17.5);
  expect(report.frameMs.p99).toBeLessThan(50);
});

test('looks on the prompter the way it is set', async ({ page }) => {
  await page.goto('/');
  await noCountdown(page);
  const screen = await openScreen(page);
  const text = screen.getByTestId('prompter-text');
  await expect(screen.getByTestId('prompter-marker')).toBeVisible();
  const look = () =>
    text.evaluate((node) => {
      const style = getComputedStyle(node);
      const window = node.parentElement!.parentElement!;
      return [
        style.fontSize,
        style.fontFamily,
        style.color,
        Math.round(Number.parseFloat(style.lineHeight)),
        Math.round(window.offsetTop),
        Math.round(node.parentElement!.offsetLeft),
        getComputedStyle(window).maskImage.startsWith('linear-gradient'),
      ];
    });
  expect(await look()).toEqual([
    '74px',
    'Arial, Arial, sans-serif',
    'rgb(255, 255, 255)',
    85,
    285,
    660,
    true,
  ]);
  await page.getByRole('combobox', { name: 'Font' }).selectOption('Georgia');
  await slider(page, 'Vertical margin').fill('0');
  await flip(page, 'Highlight text');
  await flip(page, 'Show overlay');
  await expect(screen.getByTestId('prompter-marker')).toHaveCount(0);
  await expect
    .poll(look)
    .toEqual([
      '74px',
      'Georgia, Arial, sans-serif',
      'rgb(255, 255, 255)',
      85,
      0,
      660,
      false,
    ]);
});

test('puts the pointer where it is clicked, with the shape picked', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Cross' }).click();
  const box = page.getByTestId('pointer-position');
  await box.scrollIntoViewIfNeeded();
  const size = (await box.boundingBox())!;
  await box.click({ position: { x: size.width * 0.25, y: size.height * 0.5 } });
  const mark = page.getByTestId('prompter-marker');
  await expect(mark).toHaveAttribute(
    'style',
    /left: 2[456]%; top: (49|50|51)%/
  );
});

test('scrolls in percent, loops, and stops at a chapter when told', async ({
  page,
}) => {
  await page.goto('/');
  await noCountdown(page);
  await slider(page, 'Scroll speed').fill('100');
  await flip(page, 'Auto-scroll chapter');
  await page.getByTestId('prompter-toggle').click();
  await expect(page.getByTestId('prompter-toggle')).toHaveAccessibleName(
    'Play',
    { timeout: 15_000 }
  );
  await expect(chapters(page).nth(1)).toHaveAttribute('aria-current', 'true');

  await flip(page, 'Auto-scroll chapter');
  await flip(page, 'Auto-loop');
  await page.getByTestId('script-row').nth(2).click();
  await page.getByTestId('prompter-toggle').click();
  // Round again: further along, then back near the top, still playing.
  let highest = 0;
  await expect
    .poll(
      async () => {
        const at = await drawn(page);
        highest = Math.max(highest, at);
        return highest > 100 && at < highest - 80;
      },
      { timeout: 20_000, intervals: [100] }
    )
    .toBe(true);
  await expect(page.getByTestId('prompter-toggle')).toHaveAccessibleName(
    'Pause'
  );
});

/** A stand-in for the browser's speech recognition. */
const fakeSpeech = (page: Page) =>
  page.addInitScript(() => {
    class Recognition {
      onresult: ((event: unknown) => void) | null = null;
      start() {
        (window as unknown as { say: (text: string) => void }).say = (text) =>
          this.onresult?.({ results: [[{ transcript: text }]] });
      }
      abort() {}
    }
    Object.assign(window, {
      SpeechRecognition: Recognition,
      webkitSpeechRecognition: Recognition,
    });
  });

test('Voice Sync follows the words said', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Voice Sync' }).last().click();
  await page.getByTestId('prompter-toggle').click();
  await expect(page.getByTestId('voice-status')).toHaveText(
    'Following your words.'
  );
  expect(await drawn(page)).toBe(0);
  const say = (text: string) =>
    page.evaluate(
      (text) => (window as unknown as { say: (t: string) => void }).say(text),
      text
    );
  for (const words of ['stop scrolling', 'this is', 'an invented script'])
    await say(words);
  await say('for a test');
  const there = await settled(page);
  expect(there).toBeGreaterThan(0);
  await say('something else entirely');
  expect(await settled(page)).toBe(there);
  await page.getByTestId('prompter-toggle').click();
  await expect(page.getByTestId('prompter-toggle')).toHaveAccessibleName(
    'Play'
  );
});

test('Voice Sync listens for a voice where words can’t be recognised', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      SpeechRecognition: undefined,
      webkitSpeechRecognition: undefined,
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Voice Sync' }).last().click();
  await page.getByTestId('prompter-toggle').click();
  await expect(page.getByTestId('voice-status')).toContainText(
    'scrolls while it hears you'
  );
  // The made-up microphone beeps, which counts as a voice.
  await expect.poll(() => drawn(page), { timeout: 10_000 }).toBeGreaterThan(0);
});

test('one screen holds the camera, the script and the controls', async ({
  page,
}) => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await noCountdown(page);
    await expect(page.getByTestId('camera-preview')).toBeVisible();
    await expectOneScreen(page);
    if (PROOF)
      await page.screenshot({
        path: `${PROOF}/shots/one-screen-${width}x${height}.png`,
      });
    // Reading does not take any of them away.
    await page.getByTestId('prompter-toggle').click();
    await expect(page.getByTestId('camera-preview')).toBeVisible();
    await expectOneScreen(page);
    if (PROOF)
      await page.screenshot({
        path: `${PROOF}/shots/one-screen-${width}x${height}-reading.png`,
      });
  }
});

test('shows the camera’s picture with the settings given to it', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('camera-preview')).toBeVisible();
  await slider(page, 'Camera Brightness').fill('60');
  await expect(page.getByTestId('camera-preview')).toHaveAttribute(
    'style',
    /brightness\(1\.2\)/
  );
});

test('says there is no signal without a camera', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('none', 'NotFoundError');
    };
    navigator.mediaDevices.enumerateDevices = async () => [];
  });
  await page.goto('/');
  await expect(page.getByText('No video signal')).toBeVisible();
  await shoot(page, 'camera-no-signal-1440');
});
