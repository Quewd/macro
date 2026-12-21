import { expect, type Page, test } from '@playwright/test';

// Must not break (Eric 12-20, "no High/Medium/Low"): tasks show no priority
// anywhere, so neither Sort menu offers Priority, desktop sliders submenu or
// the phone "Task list controls" sheet. The other sorts stay.
const FIXTURE = '/src/features/tasks-view/browser-test/task-sort-menus.html';
const SHOTS = process.env.TASK_SORT_SHOTS;
const KEPT = ['Updated', 'Created', 'Status', 'Due soonest'];

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('the sliders Sort submenu has no Priority', async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: 'networkidle' });
    await page.locator('[data-page-controls-menu]').click();
    await page.getByRole('menuitem', { name: /Sort/ }).hover();
    const sorts = page.getByRole('menuitemradio');
    await expect(sorts.filter({ hasText: 'Due soonest' })).toBeVisible();
    await page.waitForTimeout(200);
    await shot(page, 'desktop-sort-menu');
    for (const name of KEPT)
      await expect(sorts.filter({ hasText: name }).first()).toBeVisible();
    await expect(
      page.getByRole('menuitemradio', { name: 'Priority' })
    ).toHaveCount(0);
  });
});

test.describe('phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  test('the Task list controls sheet has no Priority sort', async ({
    page,
  }) => {
    await page.goto(`${FIXTURE}?phone`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Open task filters' }).click();
    const sort = page.getByRole('radiogroup', { name: 'Sort' });
    await expect(sort).toBeVisible();
    await page.waitForTimeout(500);
    await shot(page, 'phone-sort-sheet');
    for (const name of KEPT) await expect(sort).toContainText(name);
    await expect(sort).not.toContainText('Priority');
  });
});
