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

test('an account without staff access sees none of Quewd’s own library rows and no separate Quewd tree', async ({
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
  // The separate Quewd tree is gone: imported folders live in the categories.
  await aside
    .getByRole('button', { name: 'Expand Favorites', exact: true })
    .click();
  await expect(branch.getByText('Quewd', { exact: true })).toHaveCount(0);
  // Quewd reads at the same size as every other row.
  const size = (name: string) =>
    aside
      .getByText(name, { exact: true })
      .first()
      .evaluate((element) => getComputedStyle(element).fontSize);
  expect(await size('Projects')).toBe(await size('Recordings'));
  // The lower FAVORITES section is gone; favorites sit under the Favorites row.
  await expect(aside.getByText('FAVORITES', { exact: true })).toHaveCount(0);
  await expect(
    aside.locator('[data-drive-favorites-branch]').getByText('Note')
  ).toBeVisible();
});

test('the library opens from Media, and the import card sits just above Trash', async ({
  page,
}) => {
  await signIn(page, ['write:admin_panel']);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${FIXTURE_URL}&quewd`);
  const aside = sidebar(page);
  // LUTs, Overlays and Transitions open from Media, for staff too.
  await aside.getByText('Media', { exact: true }).click({ timeout: 30_000 });
  for (const label of STAFF_ONLY)
    await expect(aside.getByText(label, { exact: true })).toHaveCount(0);
  await page.getByTestId('drive-category-luts').click();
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

const SHOTS = process.env.IMPORT_SHOTS_DIR;

for (const [label, width, height] of [
  ['1440', 1440, 1100],
  ['390', 390, 844],
] as const) {
  test(`imported folders sit in Clients and Projects (${label} wide)`, async ({
    page,
  }) => {
    await signIn(page, []);
    await page.setViewportSize({ width, height });
    await page.goto(`${FIXTURE_URL}&quewd&clients`);
    if (width < 700) {
      // Phone size: the sidebar opens from the navigation control.
      const open = page
        .getByRole('button', { name: /menu|navigation/i })
        .first();
      await expect(open).toBeVisible({ timeout: 60_000 });
      await open.click();
    }
    const aside = width < 700 ? page.locator('body') : sidebar(page);
    const clients = aside.locator('[data-assets-category="clients"]');
    const projects = aside.locator('[data-assets-category="projects"]');
    await expect(clients).toBeVisible({ timeout: 30_000 });
    await clients
      .getByRole('button', { name: 'Expand Clients', exact: true })
      .click();
    await projects
      .getByRole('button', { name: 'Expand Projects', exact: true })
      .click();
    // Folders directly inside the imported Clients are client folders.
    await expect(clients.locator('[data-quewd-folder="q3"]')).toBeVisible();
    await expect(clients.locator('[data-quewd-folder="q2"]')).toHaveCount(0);
    // Everything else is a project, including the folder named Quewd.
    await expect(projects.locator('[data-quewd-folder="q1"]')).toBeVisible();
    await expect(projects.locator('[data-quewd-folder="q6"]')).toBeVisible();
    await expect(projects.locator('[data-quewd-folder="q3"]')).toHaveCount(0);
    // The sidebar lists folders only; files show in the main area.
    await expect(aside.locator('[data-quewd-file]')).toHaveCount(0);
    // Same path as a V2 folder with no subfolders: one row, which opens both.
    await expect(clients.getByText('acmeads', { exact: true })).toHaveCount(1);
    // A V2 folder with subfolders of its own keeps its row.
    await expect(projects.getByText('Product', { exact: true })).toHaveCount(2);
    // Subfolders open as before; one with nothing under it has no chevron.
    await clients
      .getByRole('button', { name: 'Expand shipforce', exact: true })
      .click();
    await expect(clients.getByText('Edits', { exact: true })).toBeVisible();
    await expect(
      clients.getByRole('button', { name: 'Expand Edits', exact: true })
    ).toHaveCount(0);
    // The old separate tree is gone; Refresh stays reachable.
    await expect(page.locator('[data-quewd-library]')).toHaveCount(0);
    await expect(
      projects.getByRole('button', { name: 'Refresh from Quewd' })
    ).toBeVisible();
    if (SHOTS) await page.waitForTimeout(600);
    if (SHOTS)
      await page.screenshot({ path: `${SHOTS}/categories-${label}.png` });
  });
}

test('the Projects search opens Projects only and leaves Clients as it was', async ({
  page,
}) => {
  await signIn(page, []);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${FIXTURE_URL}&quewd&clients`);
  const aside = sidebar(page);
  const clients = aside.locator('[data-assets-category="clients"]');
  const projects = aside.locator('[data-assets-category="projects"]');
  await expect(clients).toBeVisible({ timeout: 30_000 });
  // Clients starts closed; the search must not open it.
  await expect(
    clients.getByRole('button', { name: 'Expand Clients', exact: true })
  ).toHaveAttribute('aria-expanded', 'false');
  await aside.getByRole('button', { name: 'Search folders' }).click();
  await expect(
    projects.getByRole('button', { name: 'Collapse Projects', exact: true })
  ).toHaveAttribute('aria-expanded', 'true');
  await expect(
    clients.getByRole('button', { name: 'Expand Clients', exact: true })
  ).toHaveAttribute('aria-expanded', 'false');
  await expect(clients.getByText('shipforce', { exact: true })).toHaveCount(0);
  // Typing filters Projects, not Clients.
  const box = aside.getByPlaceholder('Folders');
  await box.fill('brand');
  await expect(projects.getByText('Brand Films')).toBeVisible();
  await expect(projects.getByText('Product', { exact: true })).toHaveCount(0);
  await expect(
    clients.getByRole('button', { name: 'Expand Clients', exact: true })
  ).toHaveAttribute('aria-expanded', 'false');
  // A Clients open by hand keeps all its folders while Projects is searched.
  await clients
    .getByRole('button', { name: 'Expand Clients', exact: true })
    .click();
  await expect(clients.getByText('shipforce', { exact: true })).toBeVisible();
  await expect(clients.getByText('acmeads', { exact: true })).toBeVisible();
  // Esc closes the search; Projects goes back to closed, Clients stays open.
  await box.press('Escape');
  await expect(aside.getByPlaceholder('Folders')).toHaveCount(0);
  await expect(clients.getByText('shipforce', { exact: true })).toBeVisible();
});

test('files in no folder, and files directly in Clients, show in the main area', async ({
  page,
}) => {
  await signIn(page, []);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${FIXTURE_URL}&quewd`);
  const aside = sidebar(page);
  const main = page.locator('#fixture-main');
  const file = (id: string) =>
    main.locator(`[data-quewd-card="${id}"], [data-quewd-file-row="${id}"]`);
  await aside.getByText('Projects', { exact: true }).click({ timeout: 30_000 });
  await expect(file('qf3')).toBeVisible();
  await expect(file('qf4')).toBeVisible();
  await aside.getByText('Clients', { exact: true }).click();
  await expect(file('qf2')).toBeVisible();
});
