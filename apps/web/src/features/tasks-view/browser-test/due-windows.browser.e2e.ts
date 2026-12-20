import { expect, test } from '@playwright/test';

// Must not break: every task shows under its own due window, in Fiverr
// order, with a 22px title and no priority groups, on desktop and phone.
for (const mobile of [false, true]) {
  test.describe(mobile ? 'phone' : 'desktop', () => {
    test.use({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
    });
    test('tasks sit under their due windows', async ({ page }) => {
      await page.routeWebSocket('**', (socket) => socket.close());
      await page.goto('/src/features/tasks-view/browser-test/due-windows.html');
      const grid = page.getByRole('grid', { name: 'Tasks by due window' });
      await expect(grid).toBeVisible({ timeout: 30000 });
      const titles = grid.locator('.quew-group-title');
      await expect(titles).toHaveCount(5);
      expect(
        (await titles.allInnerTexts()).map((text) => text.split('\n')[0])
      ).toEqual([
        'Overdue',
        'Due in the next 24 hours',
        'Due in the next 2\u20135 days',
        'Later',
        'No due date',
      ]);
      const section = (name: string) =>
        page.getByRole('region', { name, exact: true });
      await expect(section('Overdue')).toContainText('Due yesterday');
      await expect(section('Overdue')).toContainText('Due last week');
      await expect(section('Overdue')).toContainText('Overdue by 1d 0h');
      await expect(section('Due in the next 24 hours')).toContainText(
        'Due in 2 hours'
      );
      await expect(section('Due in the next 24 hours')).toContainText(
        'Due in 2h 00m'
      );
      // A timed task whose due time passed sits under Overdue.
      await expect(section('Overdue')).toContainText('Due this morning');
      await expect(section('Overdue')).toContainText('Overdue by 3h 00m');
      await expect(section('Due in the next 24 hours')).not.toContainText(
        'Due this morning'
      );
      await expect(section('Due in the next 2\u20135 days')).toContainText(
        'Due in 4 days'
      );
      await expect(section('Later')).toContainText('Due next month');
      await expect(section('No due date')).toContainText('Undated');
      await expect(section('Later')).not.toContainText('Due yesterday');
      await expect(grid).not.toContainText(/\b(High|Medium|Low|Urgent)\b/);
      await expect(titles.first()).toHaveCSS('font-size', '22px');
      await expect(titles.first()).toHaveCSS('font-weight', '700');
    });
  });
}
