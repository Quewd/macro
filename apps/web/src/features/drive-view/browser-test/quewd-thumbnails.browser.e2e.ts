import { readFileSync, statSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const FIXTURE = '/src/features/drive-view/browser-test/drive-redesign.html';
const MEDIA = process.env.THUMB_MEDIA_DIR ?? '';
const SHOTS = process.env.THUMB_SHOTS_DIR ?? '';
const PHOTO = `${MEDIA}/photo.png`;
const CLIP = `${MEDIA}/clip.webm`;

/** Signs imported files like the cognition service: refused for names that
 * start with "refused", else a URL to a sample picture or clip. */
async function serveImported(page: Page) {
  const served = { fileUrlCalls: [] as string[], clipBytes: 0 };
  await page.route('**/quewd/file-url*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('fileId') ?? '';
    served.fileUrlCalls.push(id);
    if (id === 'qm4')
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: '{}',
      });
    const isClip = id === 'qm2' || /^big\d*[159]$/.test(id);
    const file = isClip ? 'clip.webm' : 'photo.png';
    const expires = Math.floor(Date.now() / 1000) + 3600;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        url: `${new URL(page.url()).origin}/__media/${file}?Expires=${expires}&Signature=x`,
      }),
    });
  });
  await page.route('**/__media/**', async (route) => {
    const isClip = route.request().url().includes('clip.webm');
    const path = isClip ? CLIP : PHOTO;
    const size = statSync(path).size;
    const range = route
      .request()
      .headers()
      .range?.match(/bytes=(\d+)-(\d*)/);
    const start = range ? Number(range[1]) : 0;
    const end = Math.min(
      range?.[2] ? Number(range[2]) : size - 1,
      start + 512 * 1024 - 1,
      size - 1
    );
    const body = readFileSync(path).subarray(start, end + 1);
    if (isClip) served.clipBytes += body.length;
    await route.fulfill({
      status: range ? 206 : 200,
      headers: {
        'content-type': isClip ? 'video/webm' : 'image/png',
        'accept-ranges': 'bytes',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
      },
      body,
    });
  });
  return served;
}

async function signIn(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.localStorage.setItem('quewd:login', 'true');
  });
  await page.route('**/user/legacy_user_permissions*', (route) =>
    route.fulfill({
      json: {
        userId: 'user-1',
        email: 'person@example.test',
        permissions: [],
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

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(600); // let the fade-in finish
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

for (const [label, width, height] of [
  ['1440', 1440, 900],
  ['390', 390, 844],
] as const) {
  test(`Media albums show imported files with real thumbnails (${label} wide)`, async ({
    page,
  }) => {
    await signIn(page);
    const served = await serveImported(page);
    await page.setViewportSize({ width, height });
    await page.goto(`${FIXTURE}?quewd`);
    await page.getByTestId('drive-category-media').click({ timeout: 30_000 });
    const media = page.locator('[data-assets-media-view]');
    const tile = (id: string) => media.locator(`[data-quewd-tile="${id}"]`);

    await expect(
      tile('qm1').locator('[data-drive-thumbnail="ready"]')
    ).toBeVisible({ timeout: 20_000 });
    await expect(tile('qm1').locator('img')).toBeVisible();
    await expect(
      tile('qm2').locator('[data-drive-thumbnail="ready"]')
    ).toBeVisible({ timeout: 20_000 });
    // Refused: keeps its icon and badge, no picture, and not another file's.
    await expect(
      tile('qm4').locator('[data-drive-thumbnail="failed"]')
    ).toBeVisible({ timeout: 20_000 });
    await expect(tile('qm4').locator('img')).toHaveCount(0);
    await expect(tile('qm4').getByText('JPG', { exact: true })).toBeVisible();
    // Over 8 MB: icon kept and its picture is never requested.
    await expect(tile('qm3')).toBeVisible();
    await expect(tile('qm3').locator('img')).toHaveCount(0);
    expect(served.fileUrlCalls).not.toContain('qm3');
    // Audio and Text albums include imported files.
    await expect(
      media
        .getByRole('region', { name: 'Audio' })
        .locator('[data-quewd-tile="qm5"]')
    ).toBeVisible();
    await media.getByRole('region', { name: 'Text' }).scrollIntoViewIfNeeded();
    await shot(page, `media-landing-collapsed-${label}`);
    // Text lists 45 owned files first, so the landing's two rows end before the
    // imported one; Load more opens the whole album.
    await expect(
      media
        .getByRole('region', { name: 'Text' })
        .locator('[data-quewd-tile="qm6"]')
    ).toHaveCount(0);
    // The link opens the Text type's full view, imported files next to owned.
    await media
      .getByRole('region', { name: 'Text' })
      .getByRole('button', { name: /load more/i })
      .click();
    const full = page.locator('[data-quewd-imported-section="text"]');
    await expect(full.locator('[data-quewd-tile="qm6"]')).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, `type-text-${label}`);
    // Audio and Text tiles badge their own type, never DOC, and carry the sidebar's icons.
    const textRegion = full.getByRole('region', { name: 'Text' });
    await expect(textRegion.getByText('DOC', { exact: true })).toHaveCount(0);
    await expect(
      textRegion
        .locator('[data-quewd-tile="qm6"]')
        .getByText('TXT', { exact: true })
    ).toBeVisible();
    await expect(textRegion.locator('[data-quewd-tile="qm6"] svg')).toHaveCount(
      1
    );
    // Never the whole clip for one tile.
    expect(served.clipBytes).toBeLessThan(statSync(CLIP).size * 0.5);
    await shot(page, `media-imported-${label}`);
  });
}

/** The images-only list, as the Type filter or an album's Load more opens it. */
async function openImages(page: Page) {
  await page.waitForFunction('window.__driveState', undefined, {
    timeout: 30_000,
  });
  await page.evaluate(`(() => {
    window.__driveState.selectTab('owned');
    window.__driveState.setFacetValues('type', ['file-image']);
  })()`);
}

test('an imported folder opens in the main area as grid cards with thumbnails, and the sidebar lists folders only', async ({
  page,
}) => {
  await signIn(page);
  await serveImported(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?sidebar&closed&quewd&clients`);
  const aside = page.locator('[data-view-shell-aside]');
  const clients = aside.locator('[data-assets-category="clients"]');
  await expect(clients).toBeVisible({ timeout: 30_000 });
  await clients
    .getByRole('button', { name: 'Expand Clients', exact: true })
    .click();
  await clients
    .getByRole('button', { name: 'Expand shipforce', exact: true })
    .click();
  await clients
    .locator('[data-quewd-folder="q4"]')
    .getByText('Edits', { exact: true })
    .click();
  // The files show in the main area, never in the sidebar.
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(aside.locator('[data-quewd-file]')).toHaveCount(0);
  const view = page.locator('[data-quewd-folder-view="q4"]');
  await expect(view.locator('[data-quewd-card="qf1"]')).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    view.locator('[data-quewd-card="qm1"] [data-drive-thumbnail="ready"]')
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    view.locator('[data-quewd-card="qm2"] [data-drive-thumbnail="ready"]')
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    view.locator('[data-quewd-card="qm4"] [data-drive-thumbnail="failed"]')
  ).toBeVisible({ timeout: 20_000 });
  await shot(page, 'folder-imported-1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'folder-imported-390');
});

test('a 74,000-file library pages: few tiles and DOM nodes, first tiles fast', async ({
  page,
}, testInfo) => {
  await signIn(page);
  await serveImported(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?quewd=big`);
  await expect(page.getByTestId('drive-category-media')).toBeVisible({
    timeout: 60_000,
  });
  const t0 = Date.now();
  await page.getByTestId('drive-category-media').click();
  const media = page.locator('[data-assets-media-view]');
  await expect(media.locator('[data-quewd-tile]').first()).toBeVisible({
    timeout: 60_000,
  });
  const firstTilesMs = Date.now() - t0;
  await expect(
    media.locator('[data-quewd-tile] [data-drive-thumbnail="ready"]').first()
  ).toBeVisible({ timeout: 30_000 });
  const tiles = await media.locator('[data-quewd-tile]').count();
  const nodes = await page.evaluate(
    () => document.querySelectorAll('*').length
  );
  const counts = await media.locator('section header span').allInnerTexts();
  const result = { firstTilesMs, tiles, domNodes: nodes, albumCounts: counts };
  console.log('PERF', JSON.stringify(result));
  testInfo.attach('perf', {
    body: JSON.stringify(result),
    contentType: 'application/json',
  });
  // Each landing album shows at most two rows; counts are true totals, "+" when owned files are still paging.
  for (const name of ['Images', 'Videos', 'Audio', 'Text']) {
    const region = media.getByRole('region', { name });
    const visible = await region
      .locator('[data-quewd-tile], button.group\\/tile')
      .evaluateAll(
        (els) =>
          els.filter((el) => (el as HTMLElement).offsetParent !== null).length
      );
    expect(visible).toBeLessThanOrEqual(12);
  }
  expect(counts.every((c) => /^\d+\+?$/.test(c))).toBe(true);
  expect(tiles).toBeLessThanOrEqual(4 * 12);
  expect(nodes).toBeLessThan(6000);
  // Load more adds one page, not the library.
  const images = media.getByRole('region', { name: 'Images' });
  await images.getByRole('button', { name: /load more/i }).click();
  const full = page.locator('[data-quewd-imported-section="images"]');
  await expect(full.locator('[data-quewd-tile]').first()).toBeVisible({
    timeout: 30_000,
  });
  // The full view pages: one page of imported tiles, not 34,000.
  expect(await full.locator('[data-quewd-tile]').count()).toBeLessThanOrEqual(
    48
  );
  expect(
    await page.evaluate(() => document.querySelectorAll('*').length)
  ).toBeLessThan(6000);
});

test('the Images view lists imported pictures next to owned ones, and a second filter hides them', async ({
  page,
}) => {
  await signIn(page);
  await serveImported(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?sidebar&closed&quewd`);
  await openImages(page);
  const full = page.locator('[data-quewd-imported-section="images"]');
  await expect(
    full.locator('[data-quewd-tile="qm1"] [data-drive-thumbnail="ready"]')
  ).toBeVisible({ timeout: 20_000 });
  await expect(full.locator('[data-quewd-tile="qm4"] img')).toHaveCount(0);
  await expect(full.locator('[data-quewd-tile="qm5"]')).toHaveCount(0);
  // Two owned rows: the list shrinks to them and the section gets the rest.
  const listBox = await full
    .locator('xpath=preceding-sibling::div[1]')
    .boundingBox();
  const sectionBox = await full.boundingBox();
  expect(sectionBox?.height ?? 0).toBeGreaterThan((listBox?.height ?? 0) * 2);
  await expect(
    full.getByText('Imported images', { exact: true })
  ).toBeVisible();
  await shot(page, 'type-images-1440');
});

test.describe('real touch profile', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  test('phone: Media albums and a type view show imported files', async ({
    page,
  }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd`);
    await page.getByTestId('drive-category-media').tap({ timeout: 30_000 });
    const media = page.locator('[data-assets-media-view]');
    await expect(
      media.locator('[data-quewd-tile="qm1"] [data-drive-thumbnail="ready"]')
    ).toBeVisible({ timeout: 20_000 });
    await shot(page, 'phone-media-touch');
    await media
      .getByRole('region', { name: 'Text' })
      .getByRole('button', { name: /load more/i })
      .tap();
    await expect(
      page.locator(
        '[data-quewd-imported-section="text"] [data-quewd-tile="qm6"]'
      )
    ).toBeVisible({ timeout: 20_000 });
    await shot(page, 'phone-type-text-touch');
  });
});

test('with a Type filter on, owned files keep the normal list: context menu and sorting', async ({
  page,
}) => {
  await signIn(page);
  await serveImported(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?sidebar&closed&quewd`);
  await openImages(page);
  const row = page.getByRole('row', { name: /Brand Hero Mockup\.png/ });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Sorting: the Name header flips the order of the owned rows.
  const names = () =>
    page
      .getByRole('row')
      .evaluateAll((rows) => rows.map((r) => r.textContent ?? ''));
  await page.locator('[data-drive-sort-header="name"]').click();
  const first = await names();
  await page.locator('[data-drive-sort-header="name"]').click();
  const second = await names();
  expect(second).not.toEqual(first);
  // Imported pictures show as their own section after the list.
  await expect(
    page.locator(
      '[data-quewd-imported-section="images"] [data-quewd-tile="qm1"]'
    )
  ).toBeVisible({ timeout: 20_000 });
});

test('searching or adding a second filter hides imported files', async ({
  page,
}) => {
  await signIn(page);
  await serveImported(page);
  await page.setViewportSize({ width: 2200, height: 1000 });
  await page.goto(`${FIXTURE}?sidebar&closed&quewd`);
  await openImages(page);
  const section = page.locator('[data-quewd-imported-section="images"]');
  await expect(section.locator('[data-quewd-tile="qm1"]')).toBeVisible({
    timeout: 20_000,
  });
  const drive = (script: string) =>
    page.evaluate(`(() => { const s = window.__driveState; ${script} })()`);
  // Search text: imported tiles never show while it is set.
  await drive("s.setSearch('Beach')");
  await expect(section).toHaveCount(0);
  await drive("s.setSearch('')");
  await expect(section.locator('[data-quewd-tile="qm1"]')).toBeVisible({
    timeout: 20_000,
  });
  // A second filter (beside Type) hides them as well.
  await drive("s.setFacetValues('created-by', ['user-1'])");
  await expect(section).toHaveCount(0);
  await drive("s.setFacetValues('created-by', [])");
  await expect(section.locator('[data-quewd-tile="qm1"]')).toBeVisible({
    timeout: 20_000,
  });
  // A second Type value is not the bare single-type filter either.
  await drive("s.setFacetValues('type', ['file-image', 'file-video'])");
  await expect(section).toHaveCount(0);
});

test('with no imported files the filtered list is the normal list and is never remounted', async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?sidebar&closed`);
  await openImages(page);
  const row = page.getByRole('row', { name: /Brand Hero Mockup\.png/ });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.evaluate((el) => el.setAttribute('data-mark', 'same'));
  await page.waitForTimeout(2500); // let any imported fetch settle
  await expect(
    page.getByRole('row', { name: /Brand Hero Mockup\.png/ })
  ).toHaveAttribute('data-mark', 'same');
  await expect(page.locator('[data-quewd-imported-section]')).toHaveCount(0);
});

test('a slow imported fetch with no imported files: the list keeps its size and is not remounted', async ({
  page,
}) => {
  await signIn(page);
  await page.route('**/quewd/items*kind=file*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.fulfill({ json: { items: [] } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?sidebar&closed&slowfiles`);
  await openImages(page);
  const row = page.getByRole('row', { name: /Brand Hero Mockup\.png/ });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.evaluate((el) => {
    el.setAttribute('data-mark', 'same');
    const scroller = el.closest('[class*="overflow-y"]') as HTMLElement | null;
    if (scroller) scroller.scrollTop = 1;
  });
  const before = await row.boundingBox();
  await page.waitForTimeout(4500); // the fetch resolves with no files
  const after = await page
    .getByRole('row', { name: /Brand Hero Mockup\.png/ })
    .boundingBox();
  await expect(
    page.getByRole('row', { name: /Brand Hero Mockup\.png/ })
  ).toHaveAttribute('data-mark', 'same');
  expect(after?.height).toBe(before?.height);
  expect(after?.y).toBe(before?.y);
  await expect(page.locator('[data-quewd-imported-section]')).toHaveCount(0);
});

test('a library that is all imported: the section takes the pane, no empty list above it', async ({
  page,
}) => {
  await signIn(page);
  await serveImported(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FIXTURE}?sidebar&closed&quewd&noowned`);
  await openImages(page);
  const section = page.locator('[data-quewd-imported-section="images"]');
  await expect(
    section.locator('[data-quewd-tile="qm1"] [data-drive-thumbnail="ready"]')
  ).toBeVisible({ timeout: 20_000 });
  const box = await section.boundingBox();
  const main = await page.locator('main').boundingBox();
  expect((box?.height ?? 0) / (main?.height ?? 1)).toBeGreaterThan(0.7);
  await expect(page.getByRole('row')).toHaveCount(0);
  await expect(
    page.getByText(/no files|nothing here/i).locator('visible=true')
  ).toHaveCount(0);
  await shot(page, 'imported-only-1440');
});

test.describe('imported-only on a real touch profile', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  test('phone: the section takes the pane', async ({ page }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd&noowned`);
    await expect(page.getByTestId('drive-category-media')).toBeVisible({
      timeout: 30_000,
    });
    await page.evaluate(
      "window.__driveState.setFacetValues('type', ['file-image'])"
    );
    const section = page.locator('[data-quewd-imported-section="images"]');
    await expect(
      section.locator('[data-quewd-tile="qm1"] [data-drive-thumbnail="ready"]')
    ).toBeVisible({ timeout: 20_000 });
    await shot(page, 'imported-only-phone-touch');
  });
});

test.describe('phone layout of the imported section', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  test('phone: the list and the imported section never overlap, and both stay reachable', async ({
    page,
  }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd`);
    await expect(page.getByTestId('drive-category-media')).toBeVisible({
      timeout: 30_000,
    });
    await page.evaluate(
      "window.__driveState.setFacetValues('type', ['file-text'])"
    );
    const section = page.locator('[data-quewd-imported-section="text"]');
    await expect(section.locator('[data-quewd-tile="qm6"]')).toBeVisible({
      timeout: 20_000,
    });
    const wrapper = section.locator('xpath=preceding-sibling::div[1]');
    await shot(page, 'phone-text-owned-and-imported');
    const wBox = await wrapper.boundingBox();
    const sBox = await section.boundingBox();
    expect((wBox?.y ?? 0) + (wBox?.height ?? 0)).toBeLessThanOrEqual(
      (sBox?.y ?? 0) + 1
    );
    // Scroll the owned list to its end: its last row ends inside its box.
    const lastBottomInside = await wrapper.evaluate((el) => {
      const scrollers = [el, ...el.querySelectorAll<HTMLElement>('*')].filter(
        (n) => n.scrollHeight > n.clientHeight + 4
      );
      for (const n of scrollers) n.scrollTop = n.scrollHeight;
      const box = el.getBoundingClientRect();
      let max = 0;
      for (const n of el.querySelectorAll<HTMLElement>('*')) {
        if (n.children.length === 0 && n.textContent?.trim()) {
          max = Math.max(max, n.getBoundingClientRect().bottom);
        }
      }
      return max <= box.bottom + 1;
    });
    expect(lastBottomInside).toBe(true);
    // The New button never covers the last imported tile.
    await section.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const tile = await section
      .locator('[data-quewd-tile]')
      .last()
      .boundingBox();
    const newButton = await page
      .getByRole('button', { name: 'New', exact: true })
      .last()
      .boundingBox();
    if (tile && newButton) {
      const overlaps =
        tile.y < newButton.y + newButton.height &&
        tile.y + tile.height > newButton.y &&
        tile.x < newButton.x + newButton.width &&
        tile.x + tile.width > newButton.x;
      expect(overlaps).toBe(false);
    }
    await shot(page, 'phone-text-owned-and-imported-end');
  });
});

test.describe('phone with two owned files', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  test('phone: two owned rows shrink the list and the imported section takes the rest', async ({
    page,
  }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd`);
    await expect(page.getByTestId('drive-category-media')).toBeVisible({
      timeout: 30_000,
    });
    await page.evaluate(
      "window.__driveState.setFacetValues('type', ['file-image'])"
    );
    const section = page.locator('[data-quewd-imported-section="images"]');
    await expect(
      section.locator('[data-quewd-tile="qm1"] [data-drive-thumbnail="ready"]')
    ).toBeVisible({ timeout: 20_000 });
    const list = await section
      .locator('xpath=preceding-sibling::div[1]')
      .boundingBox();
    const box = await section.boundingBox();
    expect((list?.y ?? 0) + (list?.height ?? 0)).toBeLessThanOrEqual(
      (box?.y ?? 0) + 1
    );
    expect(box?.height ?? 0).toBeGreaterThan((list?.height ?? 0) * 1.5);
    await shot(page, 'phone-two-owned-touch');
  });
});

/** The bottom of the phone header bar: the lowest button in the top strip. */
const headerBottom = (page: Page) =>
  page.evaluate(() => {
    let bottom = 0;
    for (const b of document.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.top < 60 && r.height > 0 && r.height < 80)
        bottom = Math.max(bottom, r.bottom);
    }
    return bottom;
  });

/** After scrolling every scroller to its end, the lowest text sits above the New button. */
const lastContentClearsNew = (page: Page, root: string) =>
  page.evaluate((selector) => {
    const el = document.querySelector(selector) as HTMLElement;
    for (const n of [el, ...el.querySelectorAll<HTMLElement>('*')]) {
      if (n.scrollHeight > n.clientHeight + 4) n.scrollTop = n.scrollHeight;
    }
    const fab = [...document.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim() === 'New')
      .map((b) => b.getBoundingClientRect())
      .filter((r) => r.top > 400)
      .at(-1);
    let low = 0;
    for (const n of el.querySelectorAll<HTMLElement>('*')) {
      if (n.children.length === 0 && n.textContent?.trim()) {
        const r = n.getBoundingClientRect();
        if (r.height > 0 && r.bottom <= window.innerHeight)
          low = Math.max(low, r.bottom);
      }
    }
    return fab ? low <= fab.top + 1 : true;
  }, root);

test.describe('phone header clearance and bottom', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  test('phone: Media landing starts below the header bar and its end clears New', async ({
    page,
  }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd&noowned`);
    await page.getByTestId('drive-category-media').tap({ timeout: 30_000 });
    const heading = page.locator('[data-assets-media-view] h2').first();
    await expect(heading).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(600);
    const bar = await headerBottom(page);
    const top = (await heading.boundingBox())?.y ?? 0;
    expect(top).toBeGreaterThanOrEqual(bar);
    await shot(page, 'phone-media-header-clear');
    expect(await lastContentClearsNew(page, '[data-assets-media-view]')).toBe(
      true
    );
    await shot(page, 'phone-media-end');
  });
  test('phone: imported folder view starts below the header bar and its end clears New', async ({
    page,
  }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd`);
    await expect(page.getByTestId('drive-category-media')).toBeVisible({
      timeout: 30_000,
    });
    await page.evaluate("window.__openQuewdFolder('q4')");
    const view = page.locator('[data-quewd-folder-view="q4"]');
    const heading = view.locator('h2').first();
    await expect(heading).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(600);
    const bar = await headerBottom(page);
    const top = (await heading.boundingBox())?.y ?? 0;
    expect(top).toBeGreaterThanOrEqual(bar);
    await shot(page, 'phone-folder-header-clear');
    expect(
      await lastContentClearsNew(page, '[data-quewd-folder-view="q4"]')
    ).toBe(true);
    await shot(page, 'phone-folder-end');
  });
});

for (const mode of ['grid', 'list'] as const) {
  test(`an empty V2 Clients folder opens with what quewd.com holds (${mode})`, async ({
    page,
  }) => {
    await signIn(page);
    await page.addInitScript(
      (view) =>
        localStorage.setItem(
          'macro:pref:drive:view-mode',
          JSON.stringify(view)
        ),
      mode
    );
    await serveImported(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${FIXTURE}?sidebar&closed&quewd&clients=empty`);
    const clients = page.locator(
      '[data-view-shell-aside] [data-assets-category="clients"]'
    );
    await expect(clients).toBeVisible({ timeout: 30_000 });
    await clients.getByText('Clients', { exact: true }).click();
    const main = page.locator('main');
    const contents = main.locator('[data-imported-folder-sections]');
    await expect(contents.getByText('shipforce')).toBeVisible();
    await expect(contents.getByText('notes.pdf')).toBeVisible();
    await expect(main.getByText('This folder is empty')).toHaveCount(0);
    await shot(page, `clients-${mode}-1440`);
    // Down into a client, then out again by the path.
    await contents.getByText('shipforce').click();
    const inside = main.locator('[data-quewd-folder-view="q3"]');
    await expect(inside.getByText('Edits', { exact: true })).toBeVisible();
    await shot(page, `clients-inside-${mode}-1440`);
    await main.getByRole('button', { name: 'Clients', exact: true }).click();
    await expect(inside).toHaveCount(0);
    await expect(contents.getByText('shipforce')).toBeVisible();
  });
}

test.describe('an empty V2 Clients folder on a phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });
  test('phone: opens with what quewd.com holds, and Back leaves a client', async ({
    page,
  }) => {
    await signIn(page);
    await serveImported(page);
    await page.goto(`${FIXTURE}?mobile=1&quewd&clients=empty`);
    await page.getByTestId('drive-category-clients').click({ timeout: 30_000 });
    const contents = page.locator('[data-imported-folder-sections]');
    await expect(contents.getByText('shipforce')).toBeVisible();
    await expect(page.getByText('This folder is empty')).toHaveCount(0);
    await shot(page, 'clients-phone');
    await contents.getByText('shipforce').click();
    const inside = page.locator('[data-quewd-folder-view="q3"]');
    await expect(inside.getByText('Edits', { exact: true })).toBeVisible();
    await shot(page, 'clients-inside-phone');
    await page.getByRole('button', { name: 'Go to parent folder' }).click();
    await expect(inside).toHaveCount(0);
    await expect(contents.getByText('shipforce')).toBeVisible();
  });
});
