import { expect, type Locator, type Page, test } from '@playwright/test';

const HTML = '/src/features/drive-view/browser-test/drive-redesign.html';
const PANEL_URL = `${HTML}?panel&closed&theme=dark&quewd=tree`;
const SHOTS = process.env.ASSETS_SHOTS_DIR;
const CREATIONS = '110 - Sample Creations';

test.describe.configure({ timeout: 180_000 });

async function openFixture(page: Page, url = PANEL_URL) {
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
  await page.route('**/user/legacy_user_permissions*', (route) =>
    route.fulfill({
      json: {
        userId: 'user-1',
        email: 'person@example.test',
        permissions: [],
        licenseStatus: 'active',
        tutorialComplete: true,
      },
    })
  );
  await page.goto(url);
}

const button = (scope: Locator, name: string) =>
  scope.getByRole('button', { name, exact: true });
/** The panel's own Assets row; the panel's title is also a button of that name. */
const assetsRow = (side: Locator) =>
  side.locator('[data-sidebar-next-item="documents"]');
const rows = (scope: Locator) => scope.locator('[data-view-sidebar-item]');

async function panel(page: Page): Promise<Locator> {
  const side = page.locator('[data-ui="side-panel"]');
  await expect(assetsRow(side)).toBeVisible({ timeout: 120_000 });
  await expect(side.getByText('Trash', { exact: true })).toBeVisible();
  return side;
}

/** Opens the whole section, then each named folder by its chevron. */
async function expand(side: Locator, ...names: string[]) {
  if (await button(side, 'Expand Assets').isVisible())
    await button(side, 'Expand Assets').click();
  for (const name of names) await button(side, `Expand ${name}`).click();
}

/** New folder from the left panel's New button, as in the app. */
async function newFolder(page: Page) {
  await page
    .locator('[data-ui="side-panel"]')
    .getByRole('button', { name: /^New file or folder in/ })
    .click();
  await page.getByRole('menuitem', { name: 'New folder', exact: true }).click();
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('one click on the word Assets closes the whole section, and opens it again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page);
  const side = await panel(page);
  await expand(side, 'Clients', 'Projects', 'Sample Studio', 'Portfolio');
  expect(await rows(side).count()).toBeGreaterThan(1000);
  const before = Date.now();
  await assetsRow(side).click();
  // Trash is below the section; every row of the section itself is gone.
  await expect(rows(side)).toHaveCount(1);
  expect(Date.now() - before).toBeLessThan(2000);
  await expect(button(side, 'Expand Assets')).toBeVisible();
  await shot(page, 'desktop-closed');
  await assetsRow(side).click();
  await expect(button(side, 'Collapse Sample Studio')).toBeVisible();
  // The chevron does the same.
  await button(side, 'Collapse Assets').click();
  await expect(rows(side)).toHaveCount(1);
});

test('everything starts closed, and what was opened is still open after a reload', async ({
  page,
}) => {
  await openFixture(page);
  const side = await panel(page);
  await expect(button(side, 'Expand Assets')).toBeVisible();
  await expect(rows(side)).toHaveCount(1);
  await expand(side);
  for (const name of ['Clients', 'Favorites', 'Projects'])
    await expect(button(side, `Expand ${name}`)).toBeVisible();
  await expect(side.locator('[data-quewd-folder]')).toHaveCount(0);
  await expand(side, 'Projects', 'Sample Studio');
  await page.reload();
  const again = await panel(page);
  await expect(button(again, 'Collapse Assets')).toBeVisible();
  await expect(button(again, 'Collapse Sample Studio')).toBeVisible();
  await expect(button(again, 'Expand Portfolio')).toBeVisible();
  await expect(button(again, 'Expand Clients')).toBeVisible();
});

test('the chevron only opens the branch; the name only opens the folder', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page);
  const side = await panel(page);
  const main = page.locator('#fixture-main');
  await expand(side, 'Projects', 'Sample Studio');
  await expect(main.locator('[data-quewd-folder-view]')).toHaveCount(0);
  await button(side, 'Portfolio').click();
  await expect(main.locator('[data-quewd-folder-view]')).toBeVisible();
  await expect(button(side, 'Expand Portfolio')).toBeVisible();
  await expect(main.getByText('UPDATED 10.29').first()).toBeVisible();
});

test('only the path to the open folder opens by itself, and closes when you leave', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page);
  const side = await panel(page);
  const main = page.locator('#fixture-main');
  await expand(side, 'Projects');
  await button(side, 'Sample Studio').click();
  for (const name of ['Portfolio', 'UPDATED 10.29', CREATIONS])
    await main.getByText(name, { exact: true }).first().click();
  await expect(button(side, CREATIONS)).toHaveAttribute('aria-current', 'page');
  await expect(button(side, `Expand ${CREATIONS}`)).toBeVisible();
  await shot(page, 'desktop-deep-folder');
  await button(side, 'Topic 1').click();
  await expect(button(side, 'Expand Sample Studio')).toBeVisible();
});

test('folders sort 57, 59, 101, show their full name on hover and stay readable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page);
  const side = await panel(page);
  const path = ['Sample Studio', 'Portfolio', 'UPDATED 10.29', CREATIONS];
  await expand(side, 'Projects', ...path);
  const reels = side.locator('[data-view-sidebar-item][title*="Recreation"]');
  await expect(reels).toHaveCount(14);
  const titles = await reels.evaluateAll((all) =>
    all.map((row) => row.getAttribute('title') ?? '')
  );
  expect(titles.map((title) => Number.parseInt(title, 10))).toEqual([
    57, 59, 62, 64, 67, 70, 72, 78, 79, 81, 82, 83, 101, 108,
  ]);
  const reel = titles[0] ?? '';
  await expand(side, reel, 'work', 'second cut');
  // Eight levels down, the name still has most of the row.
  const deepest = button(side, 'Frames for review').locator('span').last();
  const width = await deepest.evaluate((name) => [
    name.scrollWidth,
    name.clientWidth,
  ]);
  expect(width[1]).toBeGreaterThanOrEqual(width[0] ?? 0);
  await shot(page, 'desktop-deep-tree');
});

test('arrow keys move through the tree, open and close folders', async ({
  page,
}) => {
  await openFixture(page);
  const side = await panel(page);
  await expand(side, 'Projects');
  await button(side, 'Sample Studio').focus();
  await page.keyboard.press('ArrowRight');
  await expect(button(side, 'Collapse Sample Studio')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(button(side, 'Portfolio')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(button(side, 'Topic 1')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(button(side, 'Portfolio')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(button(side, 'Sample Studio')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(button(side, 'Expand Sample Studio')).toBeVisible();
  await expect(button(side, 'Portfolio')).toHaveCount(0);
  // A clicked chevron stands for its row.
  await button(side, 'Expand Sample Studio').focus();
  await page.keyboard.press('ArrowDown');
  await expect(button(side, 'Topic 1')).toBeFocused();
  // With Alt or Cmd the arrow belongs to the browser.
  await assetsRow(side).focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(button(side, 'Collapse Assets')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(rows(side)).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(button(side, 'Collapse Assets')).toBeVisible();
});

test('the sidebar draws folders, never files, and nothing in a closed branch', async ({
  page,
}) => {
  await openFixture(page, `${PANEL_URL}&loose=30000`);
  const side = await panel(page);
  await expand(side, 'Projects', 'Sample Studio');
  await expect(side.locator('[data-quewd-file]')).toHaveCount(0);
  // 121 top folders, Portfolio, the eight fixed rows and the person's own.
  expect(await rows(side).count()).toBeLessThan(150);
  await button(side, 'Collapse Assets').click();
  await expect(rows(side)).toHaveCount(1, { timeout: 2000 });
});

/** List and Grid are rows of the title row's controls menu. */
const chooseView = async (page: Page, view: 'List' | 'Grid') => {
  await page.locator('[data-drive-controls-menu]').click();
  await page.getByRole('menuitemradio', { name: `${view} view` }).click();
};

test('an imported folder lists folders first, as a grid or a list, under its path', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page);
  const side = await panel(page);
  const main = page.locator('#fixture-main');
  await expand(side, 'Projects');
  await button(side, 'Sample Studio').click();
  await chooseView(page, 'Grid');
  await expect(main.locator('[data-quewd-folder-card]')).toHaveCount(1);
  await shot(page, 'desktop-grid');
  await chooseView(page, 'List');
  await expect(main.locator('[data-quewd-folder-card]')).toHaveCount(0);
  const listed = main.locator('[data-quewd-folder-row], [data-quewd-file-row]');
  await expect(listed.first()).toHaveAttribute('data-quewd-folder-row', /.+/);
  await expect(listed.nth(1)).toHaveAttribute('data-quewd-file-row', /.+/);
  await shot(page, 'desktop-list');
  await listed.first().click();
  await expect(
    main.getByText('Portfolio', { exact: true }).first()
  ).toBeVisible();
  await main.getByRole('button', { name: 'Sample Studio' }).first().click();
  await expect(listed.first()).toContainText('Portfolio');
});

test('real size: closing and opening stay quick with many branches open', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // PROFILE_OUT=<file> saves a CPU profile of loading Assets, for comparing builds.
  const profiling = process.env.PROFILE_OUT;
  const cdp = profiling ? await page.context().newCDPSession(page) : undefined;
  await cdp?.send('Profiler.enable');
  await cdp?.send('Profiler.start');
  await openFixture(page);
  const side = await panel(page);
  const main = page.locator('#fixture-main');
  if (cdp && profiling) {
    await expand(side, 'Clients');
    await expect(button(side, 'client-1027')).toBeVisible();
    const { profile } = await cdp.send('Profiler.stop');
    (await import('node:fs')).writeFileSync(profiling, JSON.stringify(profile));
    await button(side, 'Collapse Clients').click();
  }
  const timed = async (what: string, act: () => Promise<void>) => {
    const start = Date.now();
    await act();
    const ms = Date.now() - start;
    console.log(`MEASURED ${what}: ${ms} ms`);
    expect(ms).toBeLessThan(2000);
  };
  await timed('open Clients, 1,027 folders', async () => {
    await expand(side, 'Clients');
    await expect(button(side, 'client-1027')).toBeVisible();
  });
  await expand(side, 'Projects', 'Topic 1', 'Topic 2', 'Topic 3');
  console.log(`MEASURED rows drawn: ${await rows(side).count()}`);
  await timed('close Assets', async () => {
    await assetsRow(side).click();
    await expect(rows(side)).toHaveCount(1);
  });
  await timed('open Assets again', async () => {
    await assetsRow(side).click();
    await expect(button(side, 'client-1027')).toBeVisible();
  });
  await timed('open a folder of 4,025 files', async () => {
    await button(side, 'Topic 2').click();
    await expect(main.getByText(/^40[23]\d$/)).toBeVisible();
  });
});

test('folders that moved or are gone leave nothing broken', async ({
  page,
}) => {
  await openFixture(page);
  const side = await panel(page);
  await expand(side);
  await page.evaluate(() =>
    localStorage.setItem(
      'quewd:assets-folders:open-ids',
      JSON.stringify(['gone-1', 'sorted-ab12', 'section:projects'])
    )
  );
  await page.reload();
  await panel(page);
  await expect(button(side, 'Collapse Projects')).toBeVisible();
  await expand(side, 'Sample Studio');
  await expect(button(side, 'Portfolio')).toBeVisible();
});

test('phone: the same folders start closed, open by chevron and sort the same', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, `${HTML}?sidebar&closed&theme=dark&quewd=tree`);
  const aside = page.locator('body');
  // The sidebar opens from the page's navigation control.
  const menu = page.getByRole('button', { name: /menu|navigation/i }).first();
  await expect(menu).toBeVisible({ timeout: 120_000 });
  await menu.click();
  await expect(button(aside, 'Expand Projects')).toBeVisible();
  await shot(page, 'phone-closed');
  await expect(aside.locator('[data-quewd-folder]')).toHaveCount(0);
  for (const name of [
    'Projects',
    'Sample Studio',
    'Portfolio',
    'UPDATED 10.29',
    CREATIONS,
  ])
    await button(aside, `Expand ${name}`).click();
  const reels = aside.locator('[data-view-sidebar-item][title*="Recreation"]');
  await expect(reels.first()).toHaveAttribute('title', /^57 /);
  await expect(aside.locator('[data-quewd-file]')).toHaveCount(0);
  await shot(page, 'phone-deep-tree');
  // The All row closes and opens the whole section, and it is remembered.
  await button(aside, 'Collapse All').click();
  await expect(aside.locator('[data-assets-category]')).toHaveCount(0);
  await shot(page, 'phone-all-closed');
  await page.reload();
  await menu.click({ timeout: 120_000 });
  await expect(button(aside, 'Expand All')).toBeVisible();
  await expect(aside.locator('[data-assets-category]')).toHaveCount(0);
  await button(aside, 'Expand All').click();
  await expect(aside.locator('[data-assets-category]')).toHaveCount(2);
  await expect(button(aside, 'Collapse Projects')).toBeVisible();
});

for (const width of [1440, 1024, 760]) {
  test(`at ${width} wide, the controls menu floats over the list and moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openFixture(page);
    const side = await panel(page);
    await expand(side, 'Projects');
    await button(side, 'Sample Studio').click();
    const main = page.locator('#fixture-main');
    await expect(main.getByText('Portfolio').first()).toBeVisible();
    const search = page.locator('[data-assets-search-input]');
    const before = await search.boundingBox();
    const trigger = main.locator('[data-drive-controls-menu]');
    await trigger.click();
    const menu = page.locator('[data-drive-controls-menu-content]');
    await expect(menu).toBeVisible();
    // A menu, not a toolbar: rows, and no New (New lives in the sidebar).
    await expect(menu.getByRole('menuitem', { name: 'Ask iQ' })).toBeVisible();
    await expect(menu.getByRole('menuitemradio')).toHaveCount(2);
    await expect(menu.getByText('New', { exact: true })).toHaveCount(0);
    await expect(
      main.locator('[data-title-row]').getByRole('button', { name: /^New/ })
    ).toHaveCount(0);
    // Nothing below the title row moved, and the menu lies over the page.
    expect(await search.boundingBox()).toEqual(before);
    const box = await menu.boundingBox();
    expect(box && before ? box.y + box.height > before.y : false).toBe(true);
    await shot(page, `options-open-${width}`);
    // A second click on the button closes it; so does a click outside.
    const at = await trigger.boundingBox();
    if (!at) throw new Error('controls button has no box');
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(menu).toHaveCount(0);
    await trigger.click();
    await expect(menu).toBeVisible();
    await page.mouse.click(Math.round(width / 2), 860);
    await expect(menu).toHaveCount(0);
  });
}

test('imported rows have no size column, show date created, and open a Drive-style menu', async ({
  page,
}) => {
  await openFixture(page);
  const side = await panel(page);
  await expand(side, 'Projects');
  await button(side, 'Sample Studio').click();
  const main = page.locator('#fixture-main');
  await chooseView(page, 'List');
  const rows = main.locator('[data-quewd-file-row]');
  await expect(rows.first()).toBeVisible();
  // No size column, in the header or in any row.
  await expect(main.locator('[data-column="size"]')).toHaveCount(0);
  await expect(
    main.getByRole('button', { name: 'Sort by File size' })
  ).toHaveCount(0);
  // Date created is the date column and sorts.
  const created = main.getByRole('button', { name: 'Sort by Date created' });
  await expect(created).toBeVisible();
  await created.click();
  await expect(created).toHaveAttribute('aria-sort', 'descending');
  await created.click();
  await expect(created).toHaveAttribute('aria-sort', 'ascending');
  await main.getByRole('button', { name: 'Sort by Name' }).click();
  // Sort menu still offers date modified and date created.
  await main.getByRole('button', { name: 'Sort', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Date modified' })
  ).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'Date created' })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await shot(page, 'list-columns');
  // Hover shows Share, Download, Rename and Star quick icons.
  const row = rows.first();
  await row.hover();
  for (const quick of ['share', 'download', 'rename', 'star'])
    await expect(row.locator(`[data-quick="${quick}"]`)).toBeVisible();
  await shot(page, 'row-hover-icons');
  // Star marks the row; the icon turns into Unstar.
  await row.locator('[data-quick="star"]').click();
  await expect(row.locator('[data-quick="star"]')).toHaveAttribute(
    'aria-label',
    'Unstar'
  );
  // A folder row has the same icons (Share, Download, Rename, Star).
  const folderRow = main.locator('[data-quewd-folder-row]').first();
  if ((await folderRow.count()) > 0) {
    await folderRow.hover();
    for (const quick of ['share', 'download', 'rename', 'star'])
      await expect(folderRow.locator(`[data-quick="${quick}"]`)).toBeVisible();
  }
  await row.hover();
  // The three dots hold the full menu.
  await row.locator('[data-imported-more]').click();
  const menu = page.locator('[data-imported-menu]');
  for (const name of [
    'Open',
    'Download',
    'Rename',
    'Ask iQ',
    'Share',
    'Organize',
    'Star',
    'File information',
    'Move to Trash',
  ])
    await expect(menu.getByRole('menuitem', { name })).toBeVisible();
  await shot(page, 'row-menu-full');
  // Open the submenu from the keyboard: moving the pointer to it closes it.
  await menu.getByRole('menuitem', { name: 'Share' }).focus();
  await page.keyboard.press('ArrowRight');
  for (const name of ['Copy link', 'Send in chat', 'Create task', 'Email link'])
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  await shot(page, 'row-menu-share');
  // Share opens the panel with Link, Chat and Task tabs, like quewd.com.
  await page.getByRole('menuitem', { name: 'Send in chat' }).focus();
  await page.keyboard.press('Enter');
  const panel_ = page.locator('[data-share-panel]');
  await expect(panel_).toBeVisible();
  for (const tab of ['Link', 'Chat', 'Task'])
    await expect(panel_.getByRole('tab', { name: tab })).toBeVisible();
  await expect(panel_.locator('[data-share-tab="chat"]')).toBeVisible();
  await shot(page, 'share-dialog-chat');
  await panel_.getByRole('tab', { name: 'Task' }).click();
  await expect(panel_.locator('[data-share-tab="task"]')).toBeVisible();
  await shot(page, 'share-dialog-task');
  await panel_.getByRole('tab', { name: 'Link' }).click();
  await expect(panel_.locator('[data-share-tab="link"]')).toBeVisible();
  await shot(page, 'share-dialog-link');
  await page.keyboard.press('Escape');
  // File information opens with created and modified lines.
  await row.locator('[data-imported-more]').click();
  await page
    .locator('[data-imported-menu]')
    .getByRole('menuitem', { name: 'File information' })
    .click();
  await expect(page.locator('[data-quewd-info]')).toContainText('Created');
  await shot(page, 'file-information');
});

test('search finds folders first, then files, and the folder path opens that folder', async ({
  page,
}) => {
  await openFixture(page);
  const side = await panel(page);
  const main = page.locator('#fixture-main');
  // One search, under the path: none in the side panel or on Projects.
  await expect(side.getByRole('button', { name: 'Search Assets' })).toHaveCount(
    0
  );
  await expect(
    side.getByRole('button', { name: 'Search folders' })
  ).toHaveCount(0);
  const bar = page.locator('[data-assets-search-input]');
  await expect(bar).toHaveAttribute('placeholder', 'Search in Assets');
  await shot(page, 'search-bar-idle');
  await bar.fill('sample studio');
  // Typing offers matching names, then "All results"; nothing is listed yet.
  const suggestions = page.locator('[data-assets-search-suggestions]');
  await expect(suggestions).toContainText('Sample Studio');
  await expect(page.locator('[data-assets-search-all]')).toHaveText(
    'All results'
  );
  await expect(main.locator('[data-quewd-search]')).toHaveCount(0);
  await shot(page, 'search-suggestions');
  // Enter shows every match in the full window, as the Assets list.
  await bar.press('Enter');
  const hits = main.locator('[data-quewd-search-hit]');
  await expect(hits.first()).toBeVisible();
  // The folder named so comes before the files inside it.
  await expect(hits.first()).toHaveAttribute('data-kind', 'folder');
  await expect(hits.first()).toContainText('Sample Studio');
  await expect(
    main.locator('[data-imported-columns]').getByText('Location')
  ).toBeVisible();

  // What was uploaded in the app is found too, in its own section.
  await bar.fill('handbook');
  await bar.press('Enter');
  const uploads = main.locator('[data-uploads-search]');
  await expect(uploads).toContainText('Your uploads');
  await expect(uploads).toContainText('Employee Handbook.pdf');
  await shot(page, 'search-uploads');
  await bar.fill('clip 4109');
  await bar.press('Enter');
  const clip = main.locator('[data-kind="file"]', { hasText: 'Clip 4109.mp4' });
  // Name, owner, date and the folder it sits in, as the Assets list.
  await expect(clip.locator('[data-quewd-search-path]')).toHaveText(
    'Sample Studio'
  );
  await expect(clip).not.toContainText(/\d+ KB/);
  await shot(page, 'search-desktop');

  // No chips in the panel or on the results: filters live in the controls.
  await bar.click();
  await expect(page.locator('[data-assets-search-chip]')).toHaveCount(0);
  await bar.press('Escape');

  // Filter files in the controls menu narrows the library results too.
  await page.locator('[data-drive-controls-menu]').first().click();
  await page.getByRole('menuitem', { name: /Filter files/ }).click();
  await page.getByRole('menuitem', { name: 'Type' }).hover();
  await page
    .getByRole('option', { name: 'Videos' })
    .or(page.getByRole('menuitemcheckbox', { name: 'Videos' }))
    .first()
    .click();
  await page.keyboard.press('Escape');
  await expect(main.locator('[data-kind="folder"]')).toHaveCount(0);
  await expect(clip).toBeVisible();
  await shot(page, 'search-filter-videos');
  await page.getByRole('button', { name: 'Remove Type filter' }).click();
  await expect(clip).toBeVisible();

  // Right-click on a result renames it there, as in a folder.
  await clip.getByRole('button').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Clip 4109 cut.mp4');
  await page.getByRole('dialog').getByRole('textbox').press('Enter');
  await expect(main.getByText('Clip 4109 cut.mp4')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(main.getByText('Clip 4109.mp4')).toBeVisible();

  // The path on a file opens its folder, with the tree open to it.
  await clip.locator('[data-quewd-search-path]').click();
  await expect(main.locator('[data-quewd-search]')).toHaveCount(0);
  await expect(main.getByText('Clip 4109.mp4')).toBeVisible();
  await expect(button(side, 'Sample Studio')).toHaveAttribute(
    'aria-current',
    'page'
  );
  await shot(page, 'search-opened-folder');
});

test('rename, move and new folder on imported files, each with Undo', async ({
  page,
}) => {
  await openFixture(page);
  const side = await panel(page);
  const main = page.locator('#fixture-main');
  await expand(side, 'Projects');
  await button(side, 'Sample Studio').click();
  const clip = main.locator('[data-quewd-card], [data-quewd-file-row]', {
    hasText: 'Clip 4109.mp4',
  });
  await expect(clip).toBeVisible();

  // Rename: right-click, type, Enter; Undo brings the old name back.
  await clip.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const name = page.getByRole('dialog').getByRole('textbox');
  await expect(name).toHaveValue('Clip 4109.mp4');
  await name.fill('Opening shot.mp4');
  await name.press('Enter');
  await expect(main.getByText('Opening shot.mp4')).toBeVisible();
  await shot(page, 'rename-undo-toast');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(main.getByText('Clip 4109.mp4')).toBeVisible();
  await expect(main.getByText('Opening shot.mp4')).toHaveCount(0);

  // Move: find a folder by name; the file leaves this folder; Undo returns it.
  await clip.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to folder' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('portfolio');
  await shot(page, 'move-picker');
  await dialog
    .locator('[data-move-folders] button', { hasText: 'Portfolio' })
    .first()
    .click();
  await expect(main.getByText('Clip 4109.mp4')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(main.getByText('Clip 4109.mp4')).toBeVisible();

  // New folder lands in the open folder at once.
  await newFolder(page);
  await page.getByRole('dialog').getByRole('textbox').fill('Raw');
  await shot(page, 'new-folder-dialog');
  await page.getByRole('dialog').getByRole('textbox').press('Enter');
  await expect(main.getByText('Raw', { exact: true })).toBeVisible();
  await shot(page, 'new-folder-made');

  // Undo of New folder hides the empty folder again.
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(main.getByText('Raw', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Undone')).toBeVisible();

  // A second folder in the same place is refused, and says why.
  await newFolder(page);
  await page.getByRole('dialog').getByRole('textbox').fill('Portfolio');
  await page.getByRole('dialog').getByRole('textbox').press('Enter');
  await expect(
    page.getByText('A folder with that name is already there.', {
      exact: false,
    })
  ).toBeVisible();
  await expect(main.getByText('Portfolio', { exact: true })).toHaveCount(1);
  await shot(page, 'new-folder-taken');
});

test('the column header and the rows under it paint one colour, from the list tokens', async ({
  page,
}) => {
  await openFixture(page);
  await panel(page);
  const main = page.locator('#fixture-main');
  const bar = page.locator('[data-assets-search-input]');
  await bar.fill('sample studio');
  await bar.press('Enter');
  const header = main.locator('[data-imported-columns]').first();
  const row = main.locator('[data-quewd-search-hit] [role="row"]').first();
  await expect(header).toBeVisible();
  await expect(row).toBeVisible();
  // Nothing hovered or pressed: compare resting colours.
  await page.mouse.move(0, 0);
  const own = (at: Locator) =>
    at.evaluate((element) => getComputedStyle(element).backgroundColor);
  const headerColour = await own(header);
  const rowColour = await own(row);
  // Both paint a colour of their own (bg-list-header, bg-list-row) ...
  expect(headerColour).not.toBe('rgba(0, 0, 0, 0)');
  // ... and it is the same one.
  expect(rowColour).toBe(headerColour);
});

test('Assets > Clients opens the Clients page from its All clients row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture(page);
  const side = await panel(page);
  await expand(side, 'Clients');
  const all = side.getByTestId('assets-all-clients');
  await expect(all).toHaveText('All clients');
  await shot(page, 'assets-all-clients-1440');
  await all.click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-opened-split',
    'clients'
  );
});
