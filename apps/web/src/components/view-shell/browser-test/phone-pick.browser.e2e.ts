import { expect, type Page, test } from '@playwright/test';

const fixture = '/src/components/view-shell/browser-test/phone-pick.html';
const shots = process.env.PHONE_PICK_SHOTS;

async function openNavigation(page: Page, touch: boolean) {
  await (touch
    ? page.getByRole('button', { name: 'Open list' })
    : page.getByRole('button', { name: /^Show (navigation|sidebar)$/ }).first()
  ).click();
  await expect(
    page.getByRole('button', { name: 'Ship the minimap' })
  ).toBeVisible();
}

const navigationOpen = (page: Page) =>
  page.getByRole('button', { name: 'Ship the minimap' }).isVisible();

for (const touch of [false, true]) {
  test.describe(touch ? 'touch sheet' : 'narrow overlay', () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: touch,
      isMobile: touch,
    });

    test('picking a chat closes the navigation at 390px', async ({ page }) => {
      page.on('pageerror', (error) => {
        throw error;
      });
      await page.goto(fixture);
      await openNavigation(page, touch);
      const tag = touch ? 'touch' : 'narrow';
      if (shots) {
        // Let the open animation finish so the shot shows the panel.
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${shots}/phone-${tag}-open.png` });
      }
      await page.getByRole('button', { name: 'Ship the minimap' }).click();
      await expect(page.getByTestId('opened')).toHaveText('Ship the minimap');
      await expect.poll(() => navigationOpen(page)).toBe(false);
      if (shots)
        await page.screenshot({ path: `${shots}/phone-${tag}-picked.png` });

      await openNavigation(page, touch);
      await page.getByRole('button', { name: 'Drafts' }).click();
      await expect(page.getByTestId('opened')).toHaveText('Drafts');
      await expect.poll(() => navigationOpen(page)).toBe(false);

      await openNavigation(page, touch);
      await page.getByRole('button', { name: 'Filter' }).click();
      await page.waitForTimeout(1800);
      expect(await navigationOpen(page)).toBe(true);

      // Picking the current channel again closes it.
      await page.getByRole('treeitem', { name: '# general' }).click();
      await expect(page.getByTestId('opened')).toHaveText('general');
      await expect.poll(() => navigationOpen(page)).toBe(false);

      // Scrolling the rail remounts the current channel: still open.
      await openNavigation(page, touch);
      const rail = page.getByTestId('channel-rail');
      // A finger lands on a channel, then drags the rail.
      const box = (await page
        .getByRole('treeitem', { name: '# channel-3' })
        .boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + box.height / 2);
      await page.mouse.down();
      for (const top of [400, 0, 600, 0])
        await rail.evaluate((el, value) => {
          el.scrollTop = value;
        }, top);
      await page.mouse.move(box.x + 20, box.y + box.height / 2 + 80, {
        steps: 4,
      });
      await page.mouse.up();
      await page.waitForTimeout(1800);
      expect(await navigationOpen(page)).toBe(true);
      if (shots)
        await page.screenshot({
          path: `${shots}/phone-${tag}-after-scroll.png`,
        });
    });
  });
}

test.describe('wider than a phone', () => {
  test.use({ viewport: { width: 720, height: 900 } });

  test('picking keeps the narrow overlay open at 720px', async ({ page }) => {
    await page.goto(fixture);
    await openNavigation(page, false);
    await page.getByRole('button', { name: 'Ship the minimap' }).click();
    await expect(page.getByTestId('opened')).toHaveText('Ship the minimap');
    await page.waitForTimeout(1800);
    expect(await navigationOpen(page)).toBe(true);
  });
});
