import { expect, type Page, test } from '@playwright/test';

const FIXTURE_URL =
  '/src/features/drive-view/browser-test/drive-redesign.html?sidebar&closed';

const STAFF_ONLY = ['LUTs', 'Overlays', 'Transitions'];

async function signIn(page: Page, permissions: string[]) {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.localStorage.setItem('quewd:login', 'true');
  });
  await page.route('**/user/legacy_user_permissions*', (route) =>
    route.fulfill({
      json: {
        userId: 'user-1',
        email: 'person@example.test',
        permissions,
        licenseStatus: 'active',
        tutorialComplete: true,
        isAgent: false,
        hasChromeExt: false,
        hasTrialed: false,
        aiDataConsent: true,
      },
    })
  );
}

function sidebar(page: Page) {
  return page.locator('[data-view-shell-aside]');
}

test('an account without staff access sees the Quewd group but none of Quewd’s own library rows', async ({
  page,
}) => {
  await signIn(page, []);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(FIXTURE_URL);
  const aside = sidebar(page);
  await expect(aside.getByText('Recordings')).toBeVisible({ timeout: 30_000 });
  for (const label of STAFF_ONLY) {
    await expect(aside.getByText(label, { exact: true })).toHaveCount(0);
  }
  // Studio lives in Settings, not here.
  await expect(aside.getByText('Studio', { exact: true })).toHaveCount(0);
  // Favorites, Clients and Projects all start closed.
  for (const label of ['Favorites', 'Clients', 'Projects']) {
    await expect(
      aside.getByRole('button', { name: `Expand ${label}`, exact: true })
    ).toHaveAttribute('aria-expanded', 'false');
  }
  const branch = aside.locator('[data-drive-favorites-branch]');
  await expect(branch.getByText('Note')).not.toBeVisible();
  // The Quewd group (with its refresh) is for everyone, under Favorites.
  await aside
    .getByRole('button', { name: 'Expand Favorites', exact: true })
    .click();
  await expect(branch.getByText('Quewd', { exact: true })).toBeVisible();
  await expect(
    branch.getByRole('button', { name: 'Refresh from Quewd' })
  ).toBeVisible();
  // Quewd reads at the same size as every other row.
  const size = (name: string) =>
    aside
      .getByText(name, { exact: true })
      .first()
      .evaluate((element) => getComputedStyle(element).fontSize);
  expect(await size('Quewd')).toBe(await size('Recordings'));
  // The lower FAVORITES section is gone; favorites sit under the Favorites row.
  await expect(aside.getByText('FAVORITES', { exact: true })).toHaveCount(0);
  await expect(
    aside.locator('[data-drive-favorites-branch]').getByText('Note')
  ).toBeVisible();
});

test('staff see the library rows; the import card sits just above Trash', async ({
  page,
}) => {
  await signIn(page, ['write:admin_panel']);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${FIXTURE_URL}&quewd`);
  const aside = sidebar(page);
  for (const label of STAFF_ONLY) {
    await expect(aside.getByText(label, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
  }
  await aside
    .getByRole('button', { name: 'Expand Favorites', exact: true })
    .click();
  const branch = aside.locator('[data-drive-favorites-branch]');
  await branch
    .getByRole('button', { name: 'Expand Quewd', exact: true })
    .click();
  await expect(branch.getByText('Brand Films')).toBeVisible();
  // A library row with no data yet opens an empty view.
  await aside.getByText('LUTs', { exact: true }).click();
  await expect(page.locator('[data-assets-empty-view="luts"]')).toBeVisible();
  const card = aside.getByRole('button', { name: 'Import files', exact: true });
  const trash = aside.getByText('Trash', { exact: true });
  await expect(card).toBeVisible();
  const cardBox = await card.boundingBox();
  const trashBox = await trash.boundingBox();
  expect(cardBox && trashBox).toBeTruthy();
  // Nothing sits between the card and Trash.
  expect(trashBox!.y - (cardBox!.y + cardBox!.height)).toBeLessThan(80);
  expect(trashBox!.y).toBeGreaterThan(cardBox!.y);
});
