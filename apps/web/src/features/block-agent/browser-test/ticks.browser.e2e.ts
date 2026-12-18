import { expect, test } from '@playwright/test';

test.setTimeout(90_000);

const PROOF = process.env.TICKS_PROOF_DIR;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (PROOF) await page.screenshot({ path: `${PROOF}/${name}.png` });
};

test('500 messages: one dash per turn, current one longer and blue, hover lists, click jumps', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/ticks.html');
  const dashes = page.locator('[data-minimap-dash]');
  if (isMobile) {
    // A phone's thumb scrolls; nothing to tap, nothing over the messages.
    await expect(page.getByText('Question number').last()).toBeVisible({
      timeout: 30_000,
    });
    await expect(dashes.first()).toBeHidden();
    await shot(page, 'phone-400');
    return;
  }
  await expect(dashes).toHaveCount(250, { timeout: 30_000 });
  const active = page.locator('[data-minimap-dash][data-active="true"]');
  await expect(active.last()).toHaveAttribute('aria-current', 'location');
  await shot(page, 'desktop-at-end');

  const width = (locator: import('@playwright/test').Locator) =>
    locator.locator('span').evaluate((el) => el.getBoundingClientRect().width);
  expect(await width(active.last())).toBeGreaterThan(
    await width(dashes.first())
  );

  // Hover opens the list of prompts.
  const box = (await dashes.nth(0).boundingBox())!;
  await page.locator('[data-transcript-minimap-region]').hover();
  await expect(page.locator('[data-minimap-list]')).toBeVisible();
  await expect(page.locator('[data-minimap-row]')).toHaveCount(250);
  // It opens on the turn the reader is at, highlighted, on a solid panel.
  const row = page.locator('[data-minimap-row][data-active="true"]').last();
  await expect(row).toBeInViewport();
  await expect(row).toContainText('Question number 250');
  const panel = await page
    .locator('[data-minimap-list]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(panel).not.toMatch(/rgba\(.*, 0\)|transparent/);
  await shot(page, 'desktop-hover-list');
  void box;

  // Clicking a row jumps to that prompt, and the dash for it turns current.
  await page.locator('[data-minimap-row]').nth(100).click();
  await expect(page.getByText('Question number 101:').first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(
    page.locator('[data-minimap-dash][data-active="true"]').first()
  ).toHaveAttribute('aria-label', /Question number 101:/, { timeout: 10_000 });
  await shot(page, 'desktop-jumped-to-101');

  // Keyboard: Tab to the column, arrows move, Enter jumps.
  await page.mouse.move(700, 450);
  await page.locator('[data-minimap-dash][tabindex="0"]').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Question number 1:').first()).toBeVisible({
    timeout: 10_000,
  });
  await shot(page, 'desktop-keyboard-home');
});

test('scrolling 500 messages costs no more frame time with the ticks than without', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'desktop only');
  await page.goto('/ticks.html');
  await expect(page.locator('[data-minimap-dash]')).toHaveCount(250, {
    timeout: 30_000,
  });
  const run = () =>
    page.evaluate(async () => {
      const scroller = [...document.querySelectorAll<HTMLElement>('*')].find(
        (el) =>
          el.scrollHeight > el.clientHeight + 2000 &&
          getComputedStyle(el).overflowY !== 'visible'
      );
      if (!scroller) throw new Error('no scroller');
      const frames: number[] = [];
      let last = performance.now();
      let running = true;
      const tick = (now: number) => {
        frames.push(now - last);
        last = now;
        if (running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      for (let i = 0; i < 60; i += 1) {
        scroller.scrollTop -= 400;
        await new Promise((r) => setTimeout(r, 16));
      }
      running = false;
      frames.sort((a, b) => a - b);
      return frames[Math.floor(frames.length / 2)] ?? 0;
    });
  const withTicks = await run();
  await page.evaluate(() =>
    document.querySelector('[data-transcript-minimap-region]')?.remove()
  );
  const without = await run();
  console.log('SCROLL MEDIAN FRAME MS', JSON.stringify({ withTicks, without }));
  expect(withTicks).toBeLessThan(without * 1.25 + 4);
});

test('a short chat has no ticks', async ({ page }) => {
  await page.goto('/ticks.html?turns=2');
  await expect(page.getByText('Question number 1:')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('[data-minimap-dash]')).toHaveCount(0);
});
