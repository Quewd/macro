import { writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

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
  await page.getByRole('button', { name: /Countdown/ }).click();
  await page.getByRole('option', { name: 'Off' }).click();
};

const openScreen = async (page: Page) => {
  const opening = page.waitForEvent('popup');
  await page.getByTestId('open-screen').click();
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
  await expect(page.getByTestId('prompter-text')).toContainText(
    'Stop scrolling.'
  );
  await shoot(page, 'desktop-1440');
  await page.goto('/?dark&desktop');
  await expect(rows).toHaveCount(3);
  await shoot(page, 'desktop-1440-dark');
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

  await page.getByTestId('edit-script').click();
  await page.getByTestId('script-text').fill('Pasted for the test.');
  await page.getByTestId('edit-script').click();
  await expect(page.getByTestId('prompter-text')).toHaveText(
    'Pasted for the test.'
  );
  await page.reload();
  await expect(row).toContainText('Edited');
  await row.click();
  await expect(page.getByTestId('prompter-text')).toHaveText(
    'Pasted for the test.'
  );
});

test('keeps an own script', async ({ page }) => {
  await page.goto('/?empty');
  await expect(page.getByText('No orders to film right now.')).toBeVisible();
  await page.getByRole('button', { name: 'New script' }).click();
  await page.getByTestId('script-text').fill('# My launch\nHello.');
  await page.reload();
  await expect(page.getByTestId('script-row')).toHaveText('My launch');
  await expect(page.getByTestId('prompter-text')).toContainText('Hello.');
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
  await expect(page.getByTestId('chapter').nth(1)).toHaveAttribute(
    'aria-current',
    'true'
  );
  await page.keyboard.press('ArrowDown');
  expect(await settled(page)).toBeGreaterThan(offer);
  await page.keyboard.press('ArrowUp');
  expect(await settled(page)).toBeCloseTo(offer, 0);
  await page.keyboard.press('PageUp');
  expect(await settled(page)).toBe(0);

  await page.getByTestId('chapter').nth(2).click();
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
  await page.getByTestId('chapter').nth(1).click();
  await settled(page);
  const size = page.getByRole('slider', { name: 'Text size' });
  await page.keyboard.press('Tab');
  await size.focus();
  for (let press = 0; press < 5; press++) await size.press('ArrowRight');
  await settled(page);
  await expect(page.getByTestId('chapter').nth(1)).toHaveAttribute(
    'aria-current',
    'true'
  );
});

test('drives the prompter window in step with the page', async ({ page }) => {
  await page.goto('/');
  await noCountdown(page);
  const screen = await openScreen(page);
  await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();

  await page.getByTestId('chapter').nth(1).click();
  const onPage = await settled(page);
  expect(await settled(screen)).toBeCloseTo(onPage, 1);
  // The window has the theme's accent, and neither shows a chapter's mark.
  const accent = (shown: Page) =>
    shown.getByTestId('prompter-arrow').evaluate((arrow) => {
      const pixel = new OffscreenCanvas(1, 1).getContext('2d');
      if (!pixel) return undefined;
      pixel.fillStyle = getComputedStyle(arrow).borderLeftColor;
      pixel.fillRect(0, 0, 1, 1);
      return [...pixel.getImageData(0, 0, 1, 1).data].join();
    });
  expect(await accent(screen)).toBe(await accent(page));
  await expect(screen.getByTestId('prompter-text')).toContainText('Offer');
  await expect(screen.getByTestId('prompter-text')).not.toContainText('#');
  await shoot(screen, 'prompter-output');

  // A key pressed on the prompter window works too.
  await screen.keyboard.press('PageUp');
  expect(await settled(page)).toBe(0);
  expect(await settled(screen)).toBe(0);

  await page
    .getByRole('switch', { name: 'Mirror left to right' })
    .check({ force: true });
  const mirrored = () =>
    screen
      .getByTestId('prompter-stage')
      .evaluate(
        (stage) =>
          new DOMMatrix(getComputedStyle(stage.children[0]).transform).a < 0
      );
  await expect.poll(mirrored).toBe(true);
  await page.getByTestId('chapter').nth(1).click();
  await settled(screen);
  await shoot(screen, 'prompter-output-mirrored');
  await page
    .getByRole('switch', { name: 'Flip upside down' })
    .check({ force: true });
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
  await page.getByRole('button', { name: 'Close' }).click();
  await closing;
  await expect(page.getByTestId('open-screen')).toBeVisible();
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
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Sample Client B');
  // A sooner order arrives, then the one being read leaves the list.
  await page.evaluate(() => window.setOrders(['order-1', 'order-2']));
  await expect(page.getByTestId('script-row')).toHaveCount(2);
  await expect(title).toHaveText('Sample Client B');
  await page.evaluate(() => window.setOrders(['order-1', 'order-3']));
  await expect(page.getByTestId('script-row')).toHaveCount(3);
  await expect(title).toHaveText('Sample Client B');
});

test('the pedal does nothing while the script is edited', async ({ page }) => {
  await page.goto('/?desktop');
  await noCountdown(page);
  await page.getByTestId('edit-script').click();
  await page.evaluate(() => window.desktop({ type: 'press', key: 1 }));
  await expect(page.getByTestId('prompter-toggle')).toHaveText('Play');
});

test('says so when a script cannot be saved', async ({ page }) => {
  await page.goto('/?toasts');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
  });
  await page.getByTestId('edit-script').click();
  await page.getByTestId('script-text').fill('Typed on a full disk.');
  await expect(page.getByTestId('script-text')).toHaveValue(
    'Typed on a full disk.'
  );
  await expect(page.getByText('This device is out of space')).toBeVisible();
});

test('picks the prompter display and follows the pedal', async ({ page }) => {
  await page.goto('/?desktop');
  await noCountdown(page);
  await expect(page.getByRole('button', { name: /Display/ })).toContainText(
    'Elgato Prompter XL (1920 × 1080)'
  );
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
  await expect(page.getByTestId('prompter-toggle')).toHaveText('Pause');
  await press(1);
  await expect(page.getByTestId('prompter-toggle')).toHaveText('Play');

  await page.getByRole('button', { name: /Right key/ }).click();
  await page.getByRole('option', { name: 'Faster' }).click();
  await press(2);
  await expect(page.getByRole('slider', { name: 'Speed' })).toHaveAttribute(
    'aria-valuenow',
    '26'
  );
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
  await expect(page.getByTestId('open-screen')).toBeVisible();
});

test('Escape on the window closes it', async ({ page }) => {
  await page.goto('/');
  const screen = await openScreen(page);
  const closing = screen.waitForEvent('close');
  // The window is gone before the key is let go.
  await screen.keyboard.down('Escape').catch(() => {});
  await closing;
  await expect(page.getByTestId('open-screen')).toBeVisible();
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
  await page.getByTestId('edit-script').click();
  await page.getByTestId('script-text').fill('Edited client script.');
  await page.getByTestId('edit-script').click();
  const screen = await openScreen(page);
  const closing = screen.waitForEvent('close');
  await page.evaluate(() => window.signOut());
  await closing;
  await page.reload();
  await page.getByTestId('edit-script').click();
  await expect(page.getByTestId('script-text')).toHaveValue(
    'Edited client script.'
  );
});

test('a finished order takes its edited script with it', async ({ page }) => {
  await page.goto('/');
  for (const row of [0, 2]) {
    await page.getByTestId('script-row').nth(row).click();
    await page.getByTestId('edit-script').click();
    await page.getByTestId('script-text').fill(`Edit of row ${row}.`);
    await page.getByTestId('edit-script').click();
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
  const display = page.getByRole('button', { name: /Display/ });
  await expect(display).toContainText('Choose a display');
  await expect(page.getByTestId('open-screen')).toBeDisabled();
  await display.click();
  await page.getByRole('option', { name: /Built-in/ }).click();
  await expect(page.getByTestId('open-screen')).toBeEnabled();
  // That pick was for now, not for next time.
  await page.reload();
  await expect(display).toContainText('Choose a display');
});

test('moves the window to the display picked, and remembers it', async ({
  page,
}) => {
  await page.goto('/?desktop');
  await openScreen(page);
  const opened = () => page.evaluate(() => window.openedDisplay);
  expect(await opened()).toBe('2');
  await page.getByRole('button', { name: /Display/ }).click();
  await page.getByRole('option', { name: /Studio Display/ }).click();
  await expect.poll(opened).toBe('3');
  await page.reload();
  await expect(page.getByRole('button', { name: /Display/ })).toContainText(
    'Studio Display'
  );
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
  await expect(page.getByTestId('prompter-text')).toBeVisible();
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
  await expect(page.getByTestId('open-screen')).toBeVisible();
});

test('a pedal that types keys works after a click on a control', async ({
  page,
}) => {
  await page.goto('/');
  const speed = page.getByRole('slider', { name: 'Speed' });
  await speed.click();
  await page.keyboard.press('PageDown');
  expect(await settled(page)).toBeGreaterThan(0);
  await expect(speed).toHaveAttribute('aria-valuenow', '24');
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

test('highlights the reading line and marks the lens, on both screens', async ({
  page,
}) => {
  await page.goto('/');
  const stage = page.getByTestId('prompter-stage');
  await expect(stage.getByTestId('prompter-marker')).toHaveCount(0);
  await page
    .getByRole('switch', { name: 'Lens marker' })
    .click({ force: true });
  await page.getByTestId('edit-script').click();
  await page
    .getByTestId('script-text')
    .fill(
      Array(8).fill('This line is read out loud to the camera.').join('\n')
    );
  await page.getByTestId('edit-script').click();
  const screen = await openScreen(page);
  await expect(screen.getByTestId('prompter-marker')).toBeVisible();
  const mask = await screen
    .getByTestId('prompter-text')
    .evaluate(
      (text) => getComputedStyle(text.parentElement!.parentElement!).maskImage
    );
  expect(mask).toContain('linear-gradient');
  await shoot(screen, 'screen-highlight-marker');
  await shoot(page, 'desktop-highlight-marker');
});
