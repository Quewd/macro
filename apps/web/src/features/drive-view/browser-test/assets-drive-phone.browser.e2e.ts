import { expect, type Page, test } from '@playwright/test';

// The phone workspace over a library as large as the real one.
const URL =
  '/src/features/drive-view/browser-test/drive-redesign.html?mobile=1&theme=dark&quewd=tree';
const SHOTS = process.env.ASSETS_SHOTS_DIR;

test.describe.configure({ timeout: 180_000 });
test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fixture')) return;
    sessionStorage.setItem('fixture', '1');
    localStorage.clear();
    localStorage.setItem('quewd:login', 'true');
  });
  // Nothing leaves the fixture's own server.
  await page.route(
    (to) => !['127.0.0.1', 'localhost'].includes(to.hostname),
    (route) => route.abort()
  );
  await page.route('**/__macro_dev/**', (route) => route.abort());
  await page.goto(URL);
});

test('phone: search the library, open a folder from it, long press for Rename and Move', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Search Assets' }).click();
  const bar = page.locator(
    '[data-drive-mobile-search] [data-assets-search-input]'
  );
  const panel = page.locator('[data-assets-search-panel]');

  // A tap opens the same panel as the desktop: Type, Owner, Date.
  await expect(bar).toBeFocused();
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-assets-search-chip]')).toHaveCount(3);
  await shot(page, 'phone-search-panel-on-tap');

  // Typing fills the panel only; Enter brings the results.
  await bar.fill('sample studio');
  await expect(panel.locator('[data-suggestion]').first()).toBeVisible();
  await expect(page.locator('[data-quewd-search]')).toHaveCount(0);
  await shot(page, 'phone-search-typing');
  await bar.press('Enter');
  await expect(panel).toHaveCount(0);
  // No chip row on the phone's results.
  await expect(
    page.locator('[data-quewd-search] [data-assets-search-chip]')
  ).toHaveCount(0);
  const hits = page.locator('[data-quewd-search-hit]');
  await expect(hits.first()).toHaveAttribute('data-kind', 'folder');
  await shot(page, 'phone-search');

  // One tap on a folder opens it.
  await hits.first().getByRole('row').tap();
  const clip = page.locator('[data-quewd-card], [data-quewd-file-row]', {
    hasText: 'Clip 4109.mp4',
  });
  await expect(clip).toBeVisible();
  await shot(page, 'phone-folder');

  // A long press (a touch held still) opens the menu a right-click does.
  const box = await clip.boundingBox();
  if (!box) throw new Error('no clip');
  const at = { x: box.x + 60, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [at],
  });
  await page.waitForTimeout(900);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'Move to folder' })
  ).toBeVisible();
  // Drawn, not only present: the menu's holder is not see-through.
  await expect
    .poll(() =>
      page.getByRole('menuitem', { name: 'Rename' }).evaluate((item) => {
        let seen = 1;
        for (let el: Element | null = item; el; el = el.parentElement)
          seen *= Number(getComputedStyle(el).opacity);
        return seen;
      })
    )
    .toBe(1);
  await shot(page, 'phone-item-menu');
  // The same menu carries Ask iQ, Share and File information.
  for (const name of ['Ask iQ', 'Share', 'File information'])
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Share' }).tap();
  const dialog = page.locator('[data-share-panel]');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Link' })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Chat' })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Task' })).toBeVisible();
  await shot(page, 'phone-share-dialog');
});
