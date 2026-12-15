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
  await screen.keyboard.press('Escape');
  await closing;
  await expect(page.getByTestId('open-screen')).toBeVisible();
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
});
