import { expect, type Page, test } from '@playwright/test';

const FIXTURE = '/src/components/view-shell/browser-test/page-controls.html';
const SHOTS = process.env.PAGE_CONTROLS_SHOTS;

async function firstRowTop(page: Page) {
  return page
    .locator('[data-task-row="0"]')
    .evaluate((row) => row.getBoundingClientRect().top);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['narrow', { width: 390, height: 844 }],
] as const) {
  test.describe(`${device}`, () => {
    test.use({ viewport });

    test('sliders opens one floating menu of view options and moves nothing', async ({
      page,
    }) => {
      await page.goto(FIXTURE, { waitUntil: 'networkidle' });
      await expect(
        page.getByRole('button', { name: 'View options' })
      ).toHaveCount(1);
      const sliders = page.locator('[data-page-controls-menu]');
      const before = await firstRowTop(page);
      // The title row: Share and sliders once each. With no side panel here,
      // New and Search stay in the row: a page never loses its New.
      await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: 'New task' })
      ).toBeVisible();
      await shot(page, `${device}-tasks-closed`);

      await sliders.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await page.waitForTimeout(300);
      await shot(page, `${device}-tasks-open`);

      // Floats: the list under it has not moved.
      expect(await firstRowTop(page)).toBe(before);
      // The page's view options, and only those.
      for (const name of [
        'Ask iQ',
        'Filter',
        'Saved views',
        'List',
        'Board',
        'Timeline',
        'Calendar',
        'Sort',
        'Group',
      ])
        await expect(
          menu
            .getByRole('menuitem', { name, exact: false })
            .or(menu.getByRole('menuitemradio', { name, exact: false }))
            .first()
        ).toBeVisible();
      await expect(menu).not.toContainText('Share');
      await expect(menu).not.toContainText('New');
      await expect(menu).not.toContainText('Search');
      // Every submenu row carries its icon.
      for (const key of ['sort', 'group'])
        await expect(
          menu.locator(`[data-page-controls-choice="${key}"] svg`).first()
        ).toBeVisible();
      await expect(menu.getByRole('button')).toHaveCount(0);
      // No old row of buttons appears under the title row.
      await expect(page.locator('[data-title-row-extras-panel]')).toBeHidden();

      // Escape closes; the second click on sliders closes.
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await sliders.click();
      await expect(menu).toBeVisible();
      const at = await sliders.boundingBox();
      if (!at) throw new Error('sliders button has no box');
      // Once the menu has finished opening, as a person clicks again.
      await page.waitForTimeout(300);
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await expect(menu).toBeHidden();
      // A click outside closes.
      await sliders.click();
      await expect(menu).toBeVisible();
      await page.waitForTimeout(200);
      await page.mouse.click(viewport.width / 2, viewport.height - 40);
      await expect(menu).toBeHidden();

      // A choice sticks; Sort opens its submenu.
      await sliders.click();
      await menu.getByRole('menuitemradio', { name: 'Board' }).click();
      await expect(page.locator('[data-state]')).toContainText('layout=board');
      await sliders.click();
      await page.getByRole('menuitem', { name: /Sort/ }).hover();
      await expect(
        page.getByRole('menuitemradio', { name: 'Due date' })
      ).toBeVisible();
      await page.waitForTimeout(200);
      await shot(page, `${device}-tasks-open-sort`);
      await page.getByRole('menuitemradio', { name: 'Due date' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-state]')).toContainText('sort=due_date');
      expect(await firstRowTop(page)).toBe(before);
    });

    test('Filter drops the filter menu from the sliders button', async ({
      page,
    }) => {
      await page.goto(FIXTURE, { waitUntil: 'networkidle' });
      const before = await firstRowTop(page);
      await page.getByRole('button', { name: 'View options' }).click();
      await page.getByRole('menuitem', { name: /^Filter/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.getByRole('menu')).toContainText('Status');
      await page.waitForTimeout(300);
      await shot(page, `${device}-tasks-filter`);
      expect(await firstRowTop(page)).toBe(before);
    });

    test('s opens Sort, not the whole menu', async ({ page }) => {
      await page.goto(FIXTURE, { waitUntil: 'networkidle' });
      await page.locator('[data-task-row="0"]').click();
      await page.keyboard.press('s');
      await expect(
        page.getByRole('menuitemradio', { name: 'Due date' })
      ).toBeVisible();
      await page.keyboard.press('Escape');
    });

    test('the Sort submenu stays on screen', async ({ page }) => {
      await page.goto(FIXTURE, { waitUntil: 'networkidle' });
      await page.locator('[data-task-row="0"]').click();
      await page.keyboard.press('s');
      const due = page.getByRole('menuitemradio', { name: 'Due date' });
      await expect(due).toBeVisible();
      await page.waitForTimeout(300);
      const width = await page.evaluate(() => window.innerWidth);
      const menus = await page.getByRole('menu').evaluateAll((list) =>
        list.map((menu) => {
          const box = menu.getBoundingClientRect();
          return { left: box.left, right: box.right };
        })
      );
      for (const box of menus) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
      }
      await page.keyboard.press('Escape');
    });

    test('a page menu behind a row drops from the sliders button', async ({
      page,
    }) => {
      await page.goto(FIXTURE, { waitUntil: 'networkidle' });
      const before = await firstRowTop(page);
      await page.getByRole('button', { name: 'View options' }).click();
      await page.getByRole('menuitem', { name: /Saved views/ }).click();
      const views = page.locator('[data-saved-views-menu]');
      await expect(views).toBeVisible();
      const box = await views.boundingBox();
      const at = await page.locator('[data-page-controls-menu]').boundingBox();
      if (!box || !at) throw new Error('no box');
      // Under the sliders button, not somewhere off the page.
      expect(Math.abs(box.y - (at.y + at.height))).toBeLessThan(40);
      await page.getByRole('menuitem', { name: 'My open Quews' }).click();
      await expect(page.locator('[data-state]')).toContainText('view=mine');
      expect(await firstRowTop(page)).toBe(before);
    });

    test('a page still handing the row loose controls opens them floating, over the page', async ({
      page,
    }) => {
      await page.goto(`${FIXTURE}?legacy`, { waitUntil: 'networkidle' });
      const before = await firstRowTop(page);
      await page.getByRole('button', { name: 'View options' }).click();
      await expect(page.locator('[data-title-row-extras-panel]')).toBeVisible();
      // No side panel here, so its New stays: a page never loses its New.
      await expect(
        page.getByRole('button', { name: 'New task' })
      ).toBeVisible();
      await page.waitForTimeout(300);
      await shot(page, `${device}-legacy-open`);
      expect(await firstRowTop(page)).toBe(before);
    });

    test('with a side panel, New sits there once and nowhere else', async ({
      page,
    }) => {
      await page.goto(`${FIXTURE}?hosted`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(500);
      const news = page.getByRole('button', { name: 'New task' });
      await expect(news).toHaveCount(1);
      await expect(
        page.locator('[data-side-panel-new]').getByRole('button', {
          name: 'New task',
        })
      ).toHaveCount(1);
      await page.locator('[data-page-controls-menu]').click();
      await page.waitForTimeout(300);
      // The open menu hides the page from the accessibility tree.
      await expect(
        page.getByRole('button', { name: 'New task', includeHidden: true })
      ).toHaveCount(1);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await expect(news).toHaveCount(1);
    });
  });
}
