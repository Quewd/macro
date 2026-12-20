import { expect, type Page, test } from '@playwright/test';

const FIXTURE_URL = '/src/features/drive-view/browser-test/drive-redesign.html';

/** Proof screenshots, when `ASSETS_SHOTS_DIR` names a folder. */
async function snap(page: Page, name: string) {
  const dir = process.env.ASSETS_SHOTS_DIR;
  if (!dir) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** The title row's sliders button: the page's controls as one dropdown menu. */
async function openControls(page: Page) {
  await page.locator('[data-drive-controls-menu]').click();
  await expect(
    page.locator('[data-drive-controls-menu-content]')
  ).toBeVisible();
  // Open means focus has moved in: until then the menu is still opening and
  // does not yet listen for a click outside (it ignores the click that
  // opened it).
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          document.activeElement?.closest('[data-drive-controls-menu-content]')
        )
      )
    )
    .toBe(true);
}

/** List or Grid, from the controls menu. */
async function chooseView(page: Page, view: 'List' | 'Grid') {
  await openControls(page);
  await page.getByRole('menuitemradio', { name: `${view} view` }).click();
  await expect(page.locator('[data-drive-controls-menu-content]')).toHaveCount(
    0
  );
}

/** The shared filter menu, opened from the controls menu's Filter row. */
async function openFilterMenu(page: Page) {
  await openControls(page);
  await page.getByRole('menuitem', { name: /Filter files/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Modified' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.addInitScript(() => {
    window.localStorage.clear();
  });
});

test('desktop Assets root lands on sidebar category cards, then Projects unifies folders and files, supports inline expand and long filename truncation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);

  // Opening Assets lands on the sidebar's categories as cards, not a file list.
  // The dev server's first compile of the fixture can be slow.
  await expect(page.getByTestId('drive-category-projects')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId('drive-category-recent')).toBeVisible();
  await expect(page.getByTestId('drive-category-shared')).toBeVisible();

  // Drilling into Projects shows top-level owned folders + unfiled owned files.
  await page.getByTestId('drive-category-projects').click();
  await expect(page.getByRole('row', { name: /Product/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole('row', { name: /Q3 Operating Plan\.md/ })
  ).toBeVisible();
  // Filed document inside Q3 Launch is hidden in Browse mode.
  await expect(
    page.getByRole('row', { name: /Launch Readiness Checklist\.md/ })
  ).toHaveCount(0);

  // Long filename truncates cleanly without spilling horizontally.
  const longRow = page.getByRole('row', {
    name: /Quarterly Executive Business Review/,
  });
  await expect(longRow).toBeVisible();
  const hasHorizontalOverflow = await page.evaluate(() => {
    const grid = document.querySelector('[role="grid"]');
    return grid ? grid.scrollWidth > grid.clientWidth + 2 : false;
  });
  expect(hasHorizontalOverflow).toBe(false);

  // Inline folder disclosure expands Product right inside the list.
  await page
    .locator('[role="grid"] button[aria-label="Expand Product"]')
    .click();
  await expect(page.getByRole('row', { name: /Specs/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Design Assets/ })).toBeVisible();
  // NOTE: Grid-mode coverage lives in the "right-click ... Grid cards" test.
  // The header's List/Grid group collapses out of reach at the fixture's pane
  // width (a pre-existing fixture/header behavior, not the category landing).
});

test('desktop right-click opens item actions on Grid cards and the create menu on empty space', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  // Drill past the Assets category landing into the folder listing.
  await page.getByTestId('drive-category-projects').click({ timeout: 15_000 });
  await expect(page.getByRole('row', { name: /Product/ })).toBeVisible({
    timeout: 15_000,
  });

  // List: empty space below the rows opens the create menu, and its
  // choices create in place.
  const listViewport = page.locator('[data-drive-create-menu-area]');
  const listBox = await listViewport.boundingBox();
  if (!listBox) throw new Error('Drive content area has no box');
  await page.mouse.click(
    listBox.x + listBox.width / 2,
    listBox.y + listBox.height - 24,
    { button: 'right' }
  );
  const createMenu = page.getByRole('menu');
  await expect(
    createMenu.getByRole('menuitem', { name: /New folder/ }).first()
  ).toBeVisible();
  await expect(
    createMenu.getByRole('menuitem', { name: /Upload files/ })
  ).toBeVisible();
  await createMenu
    .getByRole('menuitem', { name: /New folder/ })
    .first()
    .click();
  await expect(page.getByLabel('New folder name')).toBeFocused();
  await page.getByLabel('New folder name').press('Escape');

  // A row keeps its own item menu.
  await page
    .getByRole('row', { name: /Q3 Operating Plan\.md/ })
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /New folder/ })).toHaveCount(
    0
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // Grid: a card right-click opens the same item actions as a List row,
  // for files and folders.
  await chooseView(page, 'Grid');
  for (const id of ['doc-plan', 'folder-product']) {
    await page
      .locator(`[data-drive-card-id="${id}"]`)
      .click({ button: 'right' });
    await expect(
      page.getByRole('menuitem', { name: 'Duplicate' })
    ).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: /New folder/ })
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  }

  // Grid: a card's rename field keeps the browser's own menu.
  const planCard = page.locator('[data-drive-card-id="doc-plan"]');
  await planCard.hover();
  await planCard.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const renameField = page.getByLabel('Rename Q3 Operating Plan.md');
  await expect(renameField).toBeFocused();
  await renameField.click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
  await renameField.press('Escape');

  // Grid: empty space below the cards opens the create menu.
  const gridBox = await listViewport.boundingBox();
  if (!gridBox) throw new Error('Drive content area has no box');
  await page.mouse.click(
    gridBox.x + gridBox.width / 2,
    gridBox.y + gridBox.height - 24,
    { button: 'right' }
  );
  await expect(
    page.getByRole('menuitem', { name: /New folder/ }).first()
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Starred rows have no item menu, and the create menu stays off there.
  await page.getByRole('button', { name: 'Starred' }).click();
  const starred = page.getByRole('main').getByText(/Note/).first();
  await expect(starred).toBeVisible();
  await starred.click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('desktop right-click on a landing folder opens its own menu, never Create in Assets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  const projects = page.getByTestId('drive-category-projects');
  await expect(projects).toBeVisible({ timeout: 30_000 });

  // A folder on the landing opens its own menu.
  await projects.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Open' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /New folder/ })).toHaveCount(
    0
  );
  await snap(page, 'landing-folder-right-click');
  // Its Open goes into the folder.
  await menu.getByRole('menuitem', { name: 'Open' }).click();
  await expect(page.getByRole('row', { name: /Product/ })).toBeVisible({
    timeout: 15_000,
  });
});

test('desktop right-click on empty space around the landing still opens Create in Assets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  await expect(page.getByTestId('drive-category-projects')).toBeVisible({
    timeout: 30_000,
  });
  const area = page.locator('[data-drive-create-menu-area]');
  const box = await area.boundingBox();
  if (!box) throw new Error('Drive content area has no box');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 24, {
    button: 'right',
  });
  await expect(
    page.getByRole('menuitem', { name: /New folder/ }).first()
  ).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Open' })).toHaveCount(0);
});

test('desktop keyboard navigation, extension-preserving inline rename, trash, undo, and Trash restore', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  // Drill past the Assets category landing into the folder listing.
  await page.getByTestId('drive-category-projects').click({ timeout: 15_000 });

  const grid = page.getByRole('grid', { name: 'Assets files' });
  await expect(grid).toBeVisible({ timeout: 15_000 });
  await grid.focus();

  // Create a new folder inline via Cmd/Ctrl+Shift+N.
  await page.keyboard.press('Control+Shift+N');
  const newFolderInput = page.getByLabel('New folder name');
  await expect(newFolderInput).toBeVisible();
  await newFolderInput.fill('Roadmap 2027');
  await newFolderInput.press('Enter');
  await expect(page.getByRole('row', { name: /Roadmap 2027/ })).toBeVisible();

  // Extension-preserving Finder inline rename via F2 on Employee Handbook.pdf.
  const pdfRow = page.getByRole('row', { name: /Employee Handbook\.pdf/ });
  await pdfRow.hover();
  await pdfRow.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();

  const renameInput = page.getByLabel('Rename Employee Handbook.pdf');
  await expect(renameInput).toBeVisible();
  const selection = await renameInput.evaluate((el) => {
    const input = el as HTMLInputElement;
    return {
      start: input.selectionStart,
      end: input.selectionEnd,
      selectedText: input.value.slice(
        input.selectionStart ?? 0,
        input.selectionEnd ?? 0
      ),
    };
  });
  expect(selection.selectedText).toBe('Employee Handbook');

  await renameInput.fill('Team Handbook.pdf');
  await renameInput.press('Enter');
  await expect(
    page.getByRole('row', { name: /Team Handbook\.pdf/ })
  ).toBeVisible();

  // Undo rename via Ctrl+Z restores original filename.
  await grid.focus();
  await page.keyboard.press('Control+z');
  await expect(
    page.getByRole('row', { name: /Employee Handbook\.pdf/ })
  ).toBeVisible();

  // Trash view shows soft-deleted items and supports Restore.
  await page
    .getByRole('navigation', { name: 'Assets views' })
    .getByRole('button', { name: 'Trash' })
    .click();
  await expect(page.getByText('Deprecated Onboarding Draft.md')).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).first().click();
  await expect(page.getByText('Trash is empty')).toBeVisible();
});

test('desktop inline rename and new folder fields stay usable after a commit fails', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  // Drill past the Assets category landing into the folder listing.
  await page.getByTestId('drive-category-projects').click({ timeout: 15_000 });
  const failNextCommit = () =>
    page.evaluate(() => {
      window.failNextDriveInlineCommit = true;
    });

  const grid = page.getByRole('grid', { name: 'Assets files' });
  await expect(grid).toBeVisible({ timeout: 15_000 });

  const startRename = async () => {
    const pdfRow = page.getByRole('row', { name: /Employee Handbook\.pdf/ });
    await pdfRow.hover();
    await pdfRow.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    // Type only once the closed menu has handed focus back to the field.
    await expect(page.getByRole('menu')).toHaveCount(0);
    const input = page.getByLabel('Rename Employee Handbook.pdf');
    await expect(input).toBeFocused();
    return input;
  };

  // A failed rename keeps the field, its text and the keyboard; Escape cancels.
  const renameInput = await startRename();
  await renameInput.fill('Team Handbook.pdf');
  await failNextCommit();
  await renameInput.press('Enter');
  await expect(renameInput).toBeEnabled();
  await expect(renameInput).toBeFocused();
  await expect(renameInput).toHaveValue('Team Handbook.pdf');
  await renameInput.press('Escape');
  await expect(renameInput).toHaveCount(0);
  await expect(
    page.getByRole('row', { name: /Employee Handbook\.pdf/ })
  ).toBeVisible();

  // A failed new folder keeps the field; Enter retries and creates it.
  await grid.focus();
  await page.keyboard.press('Control+Shift+N');
  const newFolderInput = page.getByLabel('New folder name');
  await newFolderInput.fill('Roadmap 2027');
  await failNextCommit();
  await newFolderInput.press('Enter');
  await expect(newFolderInput).toBeFocused();
  await expect(newFolderInput).toHaveValue('Roadmap 2027');
  await newFolderInput.press('Enter');
  await expect(newFolderInput).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Roadmap 2027/ })).toBeVisible();

  // After a failed rename, leaving the field commits it again.
  const retryInput = await startRename();
  await retryInput.fill('Team Handbook.pdf');
  await failNextCommit();
  await retryInput.press('Enter');
  await expect(retryInput).toBeFocused();
  await retryInput.blur();
  await expect(retryInput).toHaveCount(0);
  await expect(
    page.getByRole('row', { name: /Team Handbook\.pdf/ })
  ).toBeVisible();

  // A rename that fails after Drive moved away and back closes: its field is
  // gone, and Drive's shortcuts work again.
  const teamRow = page.getByRole('row', { name: /Team Handbook\.pdf/ });
  await teamRow.hover();
  await teamRow.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const awayInput = page.getByLabel('Rename Team Handbook.pdf');
  await expect(awayInput).toBeFocused();
  await awayInput.fill('Handbook 2027.pdf');
  await page.evaluate(() => {
    window.failNextDriveInlineCommit = 'held';
  });
  await awayInput.press('Enter');
  const views = page.getByRole('navigation', { name: 'Assets views' });
  await views.getByRole('button', { name: 'Trash' }).click();
  await views.getByRole('button', { name: 'My Assets' }).click();
  // Returning to the Assets root lands on the categories again; drill back in.
  await page.getByTestId('drive-category-projects').click();
  await expect(grid).toBeVisible();
  await page.evaluate(() => window.releaseDriveInlineCommit?.());
  await expect(page.getByRole('textbox', { name: /^Rename / })).toHaveCount(0);
  await grid.focus();
  await page.keyboard.press('Control+Shift+N');
  await expect(page.getByLabel('New folder name')).toBeFocused();
});

test('desktop sidebar subfolders show one row while they save, with the add button held in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE_URL}?sidebar`);
  const tree = page.getByRole('navigation', { name: 'Assets views' });
  // Projects starts closed.
  await tree
    .getByRole('button', { name: 'Expand Projects', exact: true })
    .click({ timeout: 15_000 });
  const product = tree.getByText('Product', { exact: true });
  await expect(product).toBeVisible();
  const input = page.getByLabel('New folder name');
  const pending = tree.locator('[aria-busy="true"]');

  // While the write runs, the new folder's own pending row stands in for the
  // field: the folder is listed once, not as a field and a row.
  await product.hover();
  await page.getByRole('button', { name: 'New subfolder in Product' }).click();
  await expect(input).toBeFocused();
  await input.fill('Research');
  await page.evaluate(() => {
    window.holdNextDriveInlineCreate = true;
  });
  await input.press('Enter');
  await expect(pending).toHaveCount(1);
  await expect(input).toBeHidden();
  await expect(tree.getByText('Research', { exact: true })).toHaveCount(1);
  await page.evaluate(() => window.releaseDriveInlineCommit?.());
  await expect(input).toHaveCount(0);
  await expect(pending).toHaveCount(0);
  await expect(tree.getByText('Research', { exact: true })).toHaveCount(1);

  // On a folder with no subfolders yet, the row's caret appears as the click
  // opens the field; the add button stays under the pointer.
  const research = tree.getByText('Research', { exact: true });
  await research.hover();
  const addInResearch = page.getByRole('button', {
    name: 'New subfolder in Research',
  });
  const before = await addInResearch.boundingBox();
  await addInResearch.click();
  await expect(input).toBeFocused();
  expect(await addInResearch.boundingBox()).toEqual(before);
  // Its tooltip opens above it, clear of the field below the row.
  const tooltipBox = await page.getByRole('tooltip').boundingBox();
  const inputBox = await input.boundingBox();
  expect(
    tooltipBox && inputBox && tooltipBox.y + tooltipBox.height
  ).toBeLessThanOrEqual(inputBox?.y ?? 0);

  // A failed write shows the field again, with its text and the keyboard.
  await input.fill('Interviews');
  await page.evaluate(() => {
    window.failNextDriveInlineCommit = true;
  });
  await input.press('Enter');
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Interviews');
  await expect(tree.getByText('Interviews', { exact: true })).toHaveCount(0);
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(tree.getByText('Interviews', { exact: true })).toHaveCount(1);
  // Projects' + makes a top-level folder; its row stands in while it saves.
  await page.getByRole('button', { name: 'New project folder' }).click();
  await expect(input).toBeFocused();
  await input.fill('Zeta');
  await page.evaluate(() => {
    window.holdNextDriveInlineCreate = true;
  });
  await input.press('Enter');
  await expect(pending).toHaveCount(1);
  await expect(tree.getByText('Zeta', { exact: true })).toBeVisible();
  await page.evaluate(() => window.releaseDriveInlineCommit?.());
  await expect(pending).toHaveCount(0);
});

test('desktop large folder, empty folder, folder-scoped search with Search all of Drive, and dark mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE_URL}?theme=dark`);

  // Verify dark mode attribute applied cleanly once fixture module boots.
  await expect(page.locator('html')).toHaveAttribute(
    'data-theme-light',
    'false',
    { timeout: 15_000 }
  );

  // Drill past the Assets category landing into the folder listing.
  await page.getByTestId('drive-category-projects').click();

  // Open large folder (40 items) and verify breadcrumb + search inside folder.
  await page
    .getByRole('button', { name: 'Quarterly Archive', exact: true })
    .click();
  await expect(
    page.getByRole('row', { name: /Weekly Metrics Report #01/ })
  ).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(41); // header row + 40 items

  // The one search sits under the path and always looks across Assets.
  const searchInput = page.locator('[data-assets-search-input]');
  await searchInput.fill('Handbook');
  await searchInput.press('Enter');
  await expect(
    page.getByRole('row', { name: /Employee Handbook\.pdf/ })
  ).toBeVisible();
  // Widening the search lists every owner's files, not only the viewer's.
  await expect(page.getByTestId('drive-filter-scope')).toContainText(
    'All files'
  );
  await searchInput.fill('Board Review');
  await searchInput.press('Enter');
  await expect(
    page.getByRole('row', { name: /Board Review Memo\.md/ })
  ).toBeVisible();
  await searchInput.fill('');
  await searchInput.press('Enter');

  // Open empty folder and verify tailored empty state.
  await page
    .getByRole('button', { name: 'New Initiatives', exact: true })
    .click();
  await expect(page.getByText('This folder is empty')).toBeVisible();
});

test('desktop filter bar surfaces Ask AI, sort header affordances, Modified, and My agents creator filter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  // Drill past the Assets category landing into the folder listing.
  await page.getByTestId('drive-category-projects').click({ timeout: 15_000 });

  // Sort headers expose clear clickable aria-sort semantics.
  const nameSortBtn = page.locator('[data-drive-sort-header="name"]');
  await expect(nameSortBtn).toBeVisible({ timeout: 15_000 });
  // Date created is a plain column: modified is ordered from the Sort menu.
  await expect(
    page.getByRole('columnheader', { name: 'Date created' })
  ).toBeVisible();
  await expect(
    page.locator('[data-drive-sort-header="updated_at"]')
  ).toHaveCount(0);
  await nameSortBtn.click();
  await expect(
    page.getByRole('columnheader', { name: 'Name' })
  ).toHaveAttribute('aria-sort', 'ascending');

  // Ask AI and the filters are rows of the title row's controls menu.
  await openControls(page);
  await page.getByTestId('drive-ask-ai').click();
  await expect(page.locator('[data-ask-ai-calls="1"]')).toHaveCount(1);

  // The shared filter menu: People -> My agents filters to agent-authored
  // documents even from My Drive, and shows the Soup filter chip.
  await openFilterMenu(page);
  await page.getByRole('menuitem', { name: 'People' }).hover();
  await page.getByRole('option', { name: /My agents/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByTestId('drive-filter-created-by')).toContainText(
    'My agents'
  );
  await expect(
    page.getByRole('row', { name: /Daily Research Digest\.md/ })
  ).toBeVisible();
  await expect(
    page.getByRole('row', { name: /Q3 Operating Plan\.md/ })
  ).toHaveCount(0);

  // Clear the people filter from its chip.
  await page.getByRole('button', { name: 'Remove People filter' }).click();
  await expect(page.getByTestId('drive-filter-created-by')).toHaveCount(0);
  await expect(
    page.getByRole('row', { name: /Q3 Operating Plan\.md/ })
  ).toBeVisible();

  // Modified -> Today keeps recently updated docs.
  await openFilterMenu(page);
  await page.getByRole('menuitem', { name: 'Modified' }).hover();
  await page.getByRole('menuitemradio', { name: 'Today' }).click();
  await expect(page.getByTestId('drive-filter-modified')).toContainText(
    'Today'
  );
  await expect(
    page.getByRole('row', { name: /Q3 Operating Plan\.md/ })
  ).toBeVisible();

  // Picking the source already shown keeps the other filters.
  await page.getByRole('button', { name: 'Remove Modified filter' }).click();
  await openFilterMenu(page);
  await page.getByRole('menuitem', { name: 'Source' }).hover();
  await page.getByRole('menuitemradio', { name: 'All files' }).click();
  await page.keyboard.press('Escape');
  await openFilterMenu(page);
  await page.getByRole('menuitem', { name: 'Modified' }).hover();
  await page.getByRole('menuitemradio', { name: 'Today' }).click();
  await page.keyboard.press('Escape');
  const sourceChip = page.getByTestId('drive-filter-scope');
  await sourceChip.getByRole('button').first().click();
  await page.getByRole('menuitem', { name: 'All files' }).click();
  await expect(sourceChip).toContainText('All files');
  await expect(page.getByTestId('drive-filter-modified')).toContainText(
    'Today'
  );
});

test('desktop Tags filter keeps its menu and chip to their width with a long tag name', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);

  await expect(page.locator('[data-drive-controls-menu]')).toBeVisible({
    timeout: 15_000,
  });
  await openFilterMenu(page);
  await page.getByRole('menuitem', { name: 'Tags' }).hover();
  const longTag = page.getByRole('option', { name: /Quarterly planning/ });
  await expect(longTag).toBeVisible();
  // The tag list keeps its fixed width; the long name truncates in its row.
  const listBox = await page.getByRole('listbox').boundingBox();
  expect(listBox?.width ?? 0).toBeLessThanOrEqual(270);
  await longTag.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  const chip = page.getByTestId('drive-filter-tags');
  await expect(chip).toContainText('Quarterly planning');
  const chipBox = await chip.boundingBox();
  expect(chipBox?.width ?? 0).toBeLessThanOrEqual(260);

  // The chip's value reopens the same searchable tag picker.
  await chip.getByRole('button').first().click();
  const launch = page.getByRole('option', { name: 'Launch' });
  await expect(launch).toBeVisible();

  // Only swaps the sole tag in one step: the chip stays mounted and its
  // picker stays open.
  await chip.evaluate((element) => {
    element.dataset.mark = 'kept';
  });
  await launch.hover();
  await launch.getByRole('button', { name: 'Only' }).click();
  await expect(chip).toContainText('Launch');
  await expect(chip).not.toContainText('Quarterly planning');
  await expect(chip).toHaveAttribute('data-mark', 'kept');
  await expect(launch).toBeVisible();
  await page.keyboard.press('Escape');
});

test('desktop Shared with me groups Direct vs Team & Channels with provenance badges and filters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);

  await page
    .getByRole('navigation', { name: 'Assets views' })
    .getByRole('button', { name: 'Shared with me' })
    .click();

  // Default "All" scope lists Shared directly and Team & Channels sections,
  // each from its own paged query, with badges.
  const directSection = page.locator('[data-drive-shared-section="direct"]');
  const teamSection = page.locator(
    '[data-drive-shared-section="team_or_channel"]'
  );
  await expect(directSection).toBeVisible();
  await expect(teamSection).toBeVisible();
  await expect(directSection.getByText('Board Review Memo.md')).toBeVisible();
  await expect(directSection.getByText('1:1 Feedback Notes.md')).toHaveCount(0);

  // Each section pages on its own: only Shared directly has more, and its
  // Load more adds the next page to that section without moving the other.
  await expect(
    teamSection.getByRole('button', { name: /Load more/ })
  ).toHaveCount(0);
  const teamRowsBefore = await teamSection.getByRole('row').count();
  await directSection
    .getByRole('button', { name: 'Load more in Shared directly' })
    .click();
  await expect(directSection.getByText('1:1 Feedback Notes.md')).toBeVisible();
  await expect(
    directSection.getByRole('button', { name: /Load more/ })
  ).toHaveCount(0);
  await expect(teamSection.getByRole('row')).toHaveCount(teamRowsBefore);
  await expect(
    page.getByRole('button', { name: 'Load more', exact: true })
  ).toHaveCount(0);
  await expect(
    directSection.locator('[data-share-provenance="direct"]')
  ).toBeVisible();
  await expect(
    directSection.locator('[data-share-provenance="dm"]')
  ).toBeVisible();

  await expect(teamSection.getByText('API Migration Plan.md')).toBeVisible();
  await expect(teamSection.getByText('Partner SLA Terms.pdf')).toBeVisible();
  await expect(
    teamSection.locator('[data-share-provenance="channel"]', {
      hasText: 'engineering',
    })
  ).toBeVisible();
  await expect(
    teamSection.locator('[data-share-provenance="team"]', {
      hasText: 'Acme Core',
    })
  ).toBeVisible();

  // Switch to "Shared directly" tab -> only direct & DM items remain.
  const scopeTabs = page.getByRole('radiogroup', { name: 'Share source' });
  await scopeTabs.getByText('Shared directly', { exact: true }).click();
  await expect(
    page.getByRole('row', { name: /Board Review Memo\.md/ })
  ).toBeVisible();
  await expect(
    page.getByRole('row', { name: /1:1 Feedback Notes\.md/ })
  ).toBeVisible();
  await expect(
    page.getByRole('row', { name: /API Migration Plan\.md/ })
  ).toHaveCount(0);

  // Switch to "Members & Channels" tab -> only channel & team items (including shared folder) remain.
  await scopeTabs.getByText('Members & Channels', { exact: true }).click();
  await expect(
    page.getByRole('row', { name: /API Migration Plan\.md/ })
  ).toBeVisible();
  await expect(
    page.locator('[data-drive-row-id="folder-partner"]')
  ).toBeVisible();
  await expect(
    page.getByRole('row', { name: /Board Review Memo\.md/ })
  ).toHaveCount(0);
});

test('desktop Shared with me keeps a section whose read failed, with its own Try again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE_URL}?sharedFail`);
  await page
    .getByRole('navigation', { name: 'Assets views' })
    .getByRole('button', { name: 'Shared with me' })
    .click();

  const directSection = page.locator('[data-drive-shared-section="direct"]');
  const teamSection = page.locator(
    '[data-drive-shared-section="team_or_channel"]'
  );
  // The failed section has no rows, yet stays with its error and Try again.
  await expect(teamSection.getByText('API Migration Plan.md')).toBeVisible();
  await expect(directSection.getByRole('alert')).toContainText(
    'This section couldn’t be loaded.'
  );
  await expect(directSection.getByText('Board Review Memo.md')).toHaveCount(0);

  await directSection
    .getByRole('button', { name: 'Try again loading Shared directly' })
    .click();
  await expect(directSection.getByText('Board Review Memo.md')).toBeVisible();
  await expect(directSection.getByRole('alert')).toHaveCount(0);
});

test.describe('mobile phone width (390x844 touch)', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('shows title, centered iQ, List/Grid in the filter drawer, folder breadcrumbs, search, and item action sheet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${FIXTURE_URL}?mobile=1`);

    // One-row header: title (Assets, the category landing), the centered iQ
    // (Ask iQ) mark, and the overflow menu — visible with zero overflow.
    await expect(page.getByRole('heading', { name: 'Assets' })).toBeVisible();
    await expect(page.getByTestId('drive-mobile-ask-iq')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'More actions', exact: true })
    ).toBeVisible();
    // The root shows the sidebar's categories as cards, not a file list.
    await expect(page.getByTestId('drive-category-projects')).toBeVisible();
    await expect(page.getByTestId('drive-category-recent')).toBeVisible();

    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflows).toBe(false);

    // Drill into Projects to reach the top-level folder listing.
    await page.getByTestId('drive-category-projects').click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
    await expect(
      page.locator('[data-drive-mobile-row="folder-product"]')
    ).toBeVisible();

    // Switch to Grid view from the Sort & Filter drawer, then back to List.
    await page.getByRole('button', { name: 'Open file filters' }).click();
    await page.getByRole('radio', { name: 'Grid' }).click();
    await page.getByRole('button', { name: 'Close filters' }).click();
    await expect(
      page.locator('[data-drive-mobile-card="folder-product"]')
    ).toBeVisible();
    await page.getByRole('button', { name: 'Open file filters' }).click();
    await page.getByRole('radio', { name: 'List' }).click();
    await page.getByRole('button', { name: 'Close filters' }).click();

    // Open item action sheet via ⋯ button and rename inline inside sheet.
    await page
      .getByRole('button', { name: 'More actions for Q3 Operating Plan.md' })
      .click();
    const sheet = page.getByRole('dialog', { name: 'Q3 Operating Plan.md' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Rename' }).click();
    const input = sheet.getByLabel('Rename Q3 Operating Plan.md');
    await expect(input).toBeVisible();
    await input.fill('Q3 Launch Plan.md');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Q3 Launch Plan.md')).toBeVisible();

    // Drill into Product folder and verify touch breadcrumbs + filters work inside folders.
    await page.locator('[data-drive-mobile-row="folder-product"]').click();
    await expect(page.getByRole('heading', { name: 'Product' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Folders' }).getByText('Assets')
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Open file filters' })
    ).toBeVisible();
  });

  test('a rename saved from an earlier opening of the item sheet leaves a later one alone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${FIXTURE_URL}?mobile=1`);
    // Drill past the Assets category landing to the file listing.
    await page.getByTestId('drive-category-projects').click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
    await page.evaluate(() => {
      window.holdDriveRenames = true;
    });
    const sheet = page.getByRole('dialog', { name: 'Q3 Operating Plan.md' });
    const input = sheet.getByLabel('Rename Q3 Operating Plan.md');
    const saveAs = async (name: string) => {
      await page
        .getByRole('button', { name: 'More actions for Q3 Operating Plan.md' })
        .click();
      await sheet.getByRole('button', { name: 'Rename' }).click();
      await input.fill(name);
      await sheet.getByRole('button', { name: 'Save' }).click();
      await expect(input).toBeDisabled();
    };

    // The first save is still running when the sheet is dismissed.
    await saveAs('Q3 First.md');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // A new opening of the sheet starts its own save.
    await saveAs('Q3 Second.md');

    // The first save ends: the second opening keeps its form, still saving.
    await page.evaluate(() => window.driveRenameReleases?.[0]?.());
    await expect(sheet).toBeVisible();
    await expect(input).toBeDisabled();

    // Its own save ends it.
    await page.evaluate(() => window.driveRenameReleases?.[1]?.());
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Q3 Second.md')).toBeVisible();
  });

  test('Shared with me touch switcher filters Direct vs Team & Channels without overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${FIXTURE_URL}?mobile=1`);

    // Open mobile sidebar drawer and navigate to Shared with me.
    await page.getByRole('button', { name: 'Show sidebar' }).click();
    await page.getByRole('button', { name: 'Shared with me' }).click();

    await expect(
      page.getByRole('heading', { name: 'Shared with me' })
    ).toBeVisible();
    await expect(
      page.locator('[data-drive-mobile-shared-section="direct"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-drive-mobile-shared-section="team_or_channel"]')
    ).toBeVisible();

    // Shared directly pages on its own, from a Load more inside its section.
    const mobileDirect = page.locator(
      '[data-drive-mobile-shared-section="direct"]'
    );
    await expect(mobileDirect.getByText('1:1 Feedback Notes.md')).toHaveCount(
      0
    );
    await mobileDirect
      .getByRole('button', { name: 'Load more in Shared directly' })
      .click();
    await expect(mobileDirect.getByText('1:1 Feedback Notes.md')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Load more', exact: true })
    ).toHaveCount(0);

    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflows).toBe(false);

    const mobileScopeTabs = page.getByRole('radiogroup', {
      name: 'Share source',
    });
    await mobileScopeTabs.getByText('Direct', { exact: true }).click();
    await expect(page.getByText('Board Review Memo.md')).toBeVisible();
    await expect(page.getByText('API Migration Plan.md')).toHaveCount(0);

    await mobileScopeTabs
      .getByText('Members & Channels', { exact: true })
      .click();
    await expect(page.getByText('API Migration Plan.md')).toBeVisible();
    await expect(page.getByText('Board Review Memo.md')).toHaveCount(0);
  });

  test('Shared with me touch Grid pages each section from its own Load more', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${FIXTURE_URL}?mobile=1`);
    await page.getByRole('button', { name: 'Show sidebar' }).click();
    await page.getByRole('button', { name: 'Shared with me' }).click();
    await page.getByRole('button', { name: 'Open file filters' }).click();
    await page.getByRole('radio', { name: 'Grid' }).click();
    await page.getByRole('button', { name: 'Close filters' }).click();

    await expect(
      page.locator('[data-drive-mobile-card="doc-shared-direct"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-drive-mobile-card="doc-shared-dm"]')
    ).toHaveCount(0);
    // No Load more for the whole list: it would page both sections at once.
    await expect(
      page.getByRole('button', { name: 'Load more', exact: true })
    ).toHaveCount(0);
    await page
      .getByRole('button', { name: 'Load more in Shared directly' })
      .click();
    await expect(
      page.locator('[data-drive-mobile-card="doc-shared-dm"]')
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Load more in Shared directly' })
    ).toHaveCount(0);
  });
});

test('desktop Assets sidebar lists the quewd.com rows, with Clients and Projects as categories', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE_URL}?sidebar&clients`);
  const nav = page.getByRole('navigation', { name: 'Assets views' });
  // Clients and Projects start closed.
  await nav
    .getByRole('button', { name: 'Expand Clients', exact: true })
    .click({ timeout: 15_000 });
  await nav
    .getByRole('button', { name: 'Expand Projects', exact: true })
    .click();
  await expect(nav.getByText('acmeads', { exact: true })).toBeVisible();
  const order = [
    'All',
    'Clients',
    'Favorites',
    'Media',
    'Projects',
    'Recent',
    'Recordings',
    'Shared',
  ];
  const tops = await nav.getByRole('button').allInnerTexts();
  const names = tops
    .map((text) => text.replace(/\d+$/, '').trim())
    .filter((text) => order.includes(text));
  expect(names).toEqual(order);
  // Clients lists only client folders; the Clients folder itself is not a project.
  const clients = page.locator('[data-assets-category="clients"]');
  const projects = page.locator('[data-assets-category="projects"]');
  await expect(clients.getByText('bobsmith', { exact: true })).toBeVisible();
  await expect(projects.getByText('Clients', { exact: true })).toHaveCount(0);
  await expect(projects.getByText('Product', { exact: true })).toBeVisible();
  // Clients' + opens the name field inside Clients.
  await page.getByRole('button', { name: 'New client folder' }).click();
  const input = page.getByLabel('New folder name');
  await expect(input).toBeFocused();
  await input.fill('janedoe');
  await input.press('Enter');
  await expect(clients.getByText('janedoe', { exact: true })).toBeVisible();
  await expect(projects.getByText('janedoe', { exact: true })).toHaveCount(0);
  // Every media kind opens from the one Media row.
  for (const name of ['Images', 'Videos', 'Audio', 'Text', 'LUTs', 'Overlays'])
    await expect(nav.getByRole('button', { name, exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Media', exact: true }).click();
  await expect(page.locator('[data-assets-media-view]')).toBeVisible();
  await expect(page.getByTestId('drive-category-sounds')).toBeVisible();
});

test('Media landing lists real Audio and Text albums beside Images and Videos', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  await expect(page.getByTestId('drive-category-media')).toBeVisible({
    timeout: 30_000,
  });
  await page.getByTestId('drive-category-media').click();

  const media = page.locator('[data-assets-media-view]');
  const audio = media.getByRole('region', { name: 'Audio' });
  const text = media.getByRole('region', { name: 'Text' });
  await expect(audio.getByText('Voiceover Take 3')).toBeVisible({
    timeout: 15_000,
  });
  await expect(audio.getByText('Room Tone')).toBeVisible();
  await expect(text.getByText('Interview Transcript')).toBeVisible();
  // Each file lands in its own album only; documents stay out of Text.
  await expect(text.getByText('Voiceover Take 3')).toHaveCount(0);
  await expect(audio.getByText('Interview Transcript')).toHaveCount(0);
  await expect(text.getByText('Employee Handbook')).toHaveCount(0);
  await expect(
    media.getByRole('region', { name: 'Images' }).getByText('Brand Hero Mockup')
  ).toBeVisible();

  const dir = process.env.GAP_FACETS_SHOTS ?? testInfo.outputDir;
  await page.screenshot({ path: `${dir}/media-albums-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(audio.getByText('Voiceover Take 3')).toBeVisible();
  await page.screenshot({ path: `${dir}/media-albums-phone.png` });
});

test('desktop search on an account with no imported library finds a file made in the app, by suggestion and by Enter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // No `quewd` parameter: the library has nothing, only the app's own Assets.
  await page.goto(FIXTURE_URL);
  const bar = page.locator('[data-assets-search-input]');
  await expect(bar).toBeVisible({ timeout: 30_000 });
  await expect(bar).toHaveAttribute('placeholder', 'Search in Assets');

  // Typing offers the file by name, and "All results"; the window stays put.
  await bar.click();
  await page.keyboard.type('handbook', { delay: 40 });
  const suggestions = page.locator('[data-assets-search-suggestions]');
  await expect(
    suggestions.locator('[data-suggestion="native"]', {
      hasText: 'Employee Handbook.pdf',
    })
  ).toBeVisible();
  await expect(page.locator('[data-assets-search-all]')).toHaveText(
    'All results'
  );
  await expect(page.locator('[data-quewd-search]')).toHaveCount(0);

  // Enter lists every match in the full window.
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-quewd-search]')).toBeVisible();
  await expect(
    page.locator('[data-uploads-search] [data-uploads-hit]', {
      hasText: 'Employee Handbook.pdf',
    })
  ).toBeVisible();

  // Escape clears the search and the folder comes back.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-quewd-search]')).toHaveCount(0);
  await expect(bar).toHaveValue('');
});

test('desktop search as the release smoke runs it: type, pause, Enter lists the file in the full window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  const bar = page.getByPlaceholder('Search in Assets').first();
  await expect(bar).toBeVisible({ timeout: 30_000 });
  await bar.click();
  await page.keyboard.type('handbook', { delay: 40 });
  // The pause the smoke takes: the suggestions ask the library meanwhile.
  await page.waitForTimeout(1500);
  // Asking must never take the box (and its focus) out of the page.
  expect(
    await page.evaluate(() =>
      document.activeElement?.hasAttribute('data-assets-search-input')
    )
  ).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-quewd-search]')).toBeVisible();
  await expect(
    page.locator('[data-uploads-search] [data-uploads-hit]', {
      hasText: 'Employee Handbook.pdf',
    })
  ).toBeVisible();
});

test('Assets search opens a Drive-style panel on click, suggests while typing without touching the page, and shows results only on Enter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  const bar = page.locator('[data-assets-search-input]');
  await expect(bar).toBeVisible({ timeout: 30_000 });
  const panel = page.locator('[data-assets-search-panel]');
  const chips = page.locator('[data-assets-search-chip]');

  // No chips anywhere: filters live in the controls menu. With no recent
  // searches yet, a click in the empty box has nothing to offer.
  await bar.click();
  await expect(panel).toHaveCount(0);
  await expect(chips).toHaveCount(0);

  // Typing fills the panel; the page under it stays as it was.
  await page.keyboard.type('handbook', { delay: 30 });
  await expect(
    panel.locator('[data-suggestion="native"]', {
      hasText: 'Employee Handbook.pdf',
    })
  ).toBeVisible();
  await expect(page.getByTestId('drive-category-projects')).toBeVisible();
  await expect(page.locator('[data-quewd-search]')).toHaveCount(0);
  await expect(chips).toHaveCount(0);
  await snap(page, 'desktop-search-typing');

  // Suggestions search all of Assets: a file inside a folder, not on screen.
  await bar.fill('');
  await bar.click();
  await page.keyboard.type('mockup', { delay: 30 });
  const mockup = panel.locator('[data-suggestion="native"]', {
    hasText: 'Brand Hero Mockup.png',
  });
  await expect(mockup).toBeVisible();
  // As in Drive, the row names the folder it sits in.
  await expect(mockup).toContainText('Design Assets');
  await expect(page.locator('[data-quewd-search]')).toHaveCount(0);
  await bar.fill('handbook');
  await expect(
    panel.locator('[data-suggestion="native"]', {
      hasText: 'Employee Handbook.pdf',
    })
  ).toBeVisible();

  // Enter puts every match in the main view and closes the panel.
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-quewd-search]')).toBeVisible();
  await expect(panel).toHaveCount(0);
  // Filters live in the panel and the controls menu, not on the results.
  await expect(
    page.locator('[data-quewd-search] [data-assets-search-chip]')
  ).toHaveCount(0);
  await expect(
    page.locator('[data-uploads-search] [data-uploads-hit]', {
      hasText: 'Employee Handbook.pdf',
    })
  ).toBeVisible();
  await snap(page, 'desktop-search-results');

  // Back to the folder; the next click shows that search under Recent.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-quewd-search]')).toHaveCount(0);
  await bar.evaluate((input) => (input as HTMLInputElement).blur());
  await expect(panel).toHaveCount(0);
  await bar.click();
  await expect(
    panel.locator('[data-suggestion="recent"]', { hasText: 'handbook' })
  ).toBeVisible();
  await expect(chips).toHaveCount(0);
  await snap(page, 'desktop-search-panel-on-click');
  await snap(page, 'desktop-search-recent');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toBeVisible();
  await snap(page, 'phone-width-search-panel');
  await page.setViewportSize({ width: 1440, height: 900 });

  // A suggestion clicked opens that item.
  await bar.click();
  await page.keyboard.type('employee', { delay: 30 });
  await panel
    .locator('[data-suggestion="native"]', { hasText: 'Employee Handbook.pdf' })
    .click();
  await expect(page.getByTestId('opened-log')).toContainText(
    'Employee Handbook.pdf'
  );
  await expect(panel).toHaveCount(0);
});

test('a click on the page closes the search panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  const bar = page.locator('[data-assets-search-input]');
  await expect(bar).toBeVisible({ timeout: 30_000 });
  await bar.click();
  await page.keyboard.type('handbook', { delay: 30 });
  const panel = page.locator('[data-assets-search-panel]');
  await expect(panel).toBeVisible();
  await page.mouse.click(720, 700);
  await expect(panel).toHaveCount(0);
});

test('the controls menu floats over the page: rows, no New, closes on outside click or a second click', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  await page.getByTestId('drive-category-projects').click({ timeout: 30_000 });
  // By its markup: an open menu hides the page from the accessibility tree,
  // and the row has to be measured while the menu is open.
  const firstRow = page.locator('[role="row"]', {
    hasText: 'Q3 Operating Plan.md',
  });
  await expect(firstRow).toBeVisible({ timeout: 15_000 });
  const before = await firstRow.boundingBox();

  // No toolbar row in the title bar: no New, no List/Grid buttons.
  await expect(page.locator('[data-title-row-extras]')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Grid', exact: true })
  ).toHaveCount(0);

  await openControls(page);
  const menu = page.locator('[data-drive-controls-menu-content]');
  for (const name of [/Ask AI/, /Filter files/]) {
    await expect(menu.getByRole('menuitem', { name })).toBeVisible();
  }
  for (const name of ['List view', 'Grid view']) {
    await expect(menu.getByRole('menuitemradio', { name })).toBeVisible();
  }
  await expect(
    menu.getByRole('menuitem', { name: /Sort files/ })
  ).toBeVisible();
  await expect(menu.getByText('New', { exact: true })).toHaveCount(0);
  // Opening the menu moved nothing.
  expect(await firstRow.boundingBox()).toEqual(before);
  await snap(page, 'desktop-controls-menu');
  await menu.getByRole('menuitem', { name: /Sort files/ }).hover();
  await expect(
    page.getByRole('menuitemradio', { name: 'Last modified' })
  ).toBeVisible();
  await snap(page, 'desktop-controls-menu-sort');

  // A second click on the button closes it.
  const trigger = await page
    .locator('[data-drive-controls-menu]')
    .boundingBox();
  if (!trigger) throw new Error('controls button has no box');
  await page.mouse.click(
    trigger.x + trigger.width / 2,
    trigger.y + trigger.height / 2
  );
  await expect(menu).toHaveCount(0);

  // A click outside closes it too.
  await openControls(page);
  await page.mouse.click(720, 860);
  await expect(menu).toHaveCount(0);
  expect(await firstRow.boundingBox()).toEqual(before);
});

test('the list column header row paints the same colour as the rows under it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FIXTURE_URL);
  const header = page.locator('[data-imported-columns]').first();
  await expect(header).toBeVisible({ timeout: 30_000 });
  const colours = await header.evaluate((row) => {
    /** The first painted background at or above an element. */
    const painted = (from: Element | null) => {
      for (let at = from; at; at = at.parentElement) {
        const colour = getComputedStyle(at).backgroundColor;
        if (colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent')
          return colour;
      }
      return 'none';
    };
    const own = getComputedStyle(row).backgroundColor;
    const under = painted(row.parentElement);
    return { own, under };
  });
  expect(colours.own).toBe(colours.under);
  await snap(page, 'desktop-header-row');
});
