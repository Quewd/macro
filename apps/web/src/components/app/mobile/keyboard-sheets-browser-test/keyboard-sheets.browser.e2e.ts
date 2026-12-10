import { expect, type Page, test } from '@playwright/test';

const PROOF = process.env.KEYBOARD_SHEETS_PROOF_DIR;

async function shot(page: Page, name: string) {
  if (!PROOF) return;
  await page.screenshot({ path: `${PROOF}/${name}.png` });
}

/** The float host: the parent of the float regions. */
const hostPaddingBottom = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector('[data-float-region]')?.parentElement;
    return host ? getComputedStyle(host).paddingBottom : null;
  });

/**
 * Covers the layout's bottom as an overlaid keyboard does: the visual viewport
 * shrinks, the layout does not. Emulation.setVisibleSize is tried first; when
 * the headless shell ignores it, a page scale shrinks the visual viewport the
 * same way (innerHeight stays, visualViewport.height drops).
 */
async function raiseKeyboard(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const width = page.viewportSize()?.width ?? 390;
  await cdp
    .send('Emulation.setVisibleSize', { width, height: 460 })
    .catch(() => undefined);
  const shrank = await page.evaluate(
    () => (window.visualViewport?.height ?? innerHeight) < innerHeight - 80
  );
  if (!shrank)
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.9 });
  await page.waitForFunction(
    () => (window.visualViewport?.height ?? innerHeight) < innerHeight - 80
  );
  return { cdp, usedSetVisibleSize: shrank };
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => console.log(`pageerror: ${error.message}`));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
});

test('the float host clears the home indicator, and drops to the gutter above the keyboard', async ({
  page,
}) => {
  await page.evaluate(() =>
    document.documentElement.style.setProperty('--safe-bottom', '34px')
  );
  await expect.poll(() => hostPaddingBottom(page)).toBe('34px');
  const restingPadding = await hostPaddingBottom(page);

  await page.getByRole('button', { name: 'Rename' }).click();
  const input = page.getByRole('textbox', { name: 'Name' });
  await input.focus();
  await raiseKeyboard(page);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue(
          '--virtual-keyboard-height'
        )
      )
    )
    .not.toBe('0px');
  const keyboardPadding = await hostPaddingBottom(page);
  console.log(
    JSON.stringify({ restingPadding, keyboardPadding, test: 'float-host' })
  );
  expect(keyboardPadding).toBe('12px');
});

test('a bottom sheet with a field stays above the keyboard', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Rename' }).click();
  const sheet = page.getByTestId('sheet');
  await expect(sheet).toBeInViewport({ ratio: 1 });
  await page.getByRole('textbox', { name: 'Name' }).focus();
  const { usedSetVisibleSize } = await raiseKeyboard(page);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const sheet = document.querySelector('[data-testid="sheet"]');
        const viewport = window.visualViewport;
        if (!sheet || !viewport) return false;
        return (
          sheet.getBoundingClientRect().bottom <=
          viewport.offsetTop + viewport.height
        );
      })
    )
    .toBe(true);
  const values = await page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="sheet"]');
    const viewport = window.visualViewport;
    return {
      innerHeight,
      visualViewportHeight: viewport?.height,
      visualViewportOffsetTop: viewport?.offsetTop,
      virtualKeyboardHeight: getComputedStyle(
        document.documentElement
      ).getPropertyValue('--virtual-keyboard-height'),
      sheetBottom: sheet?.getBoundingClientRect().bottom,
    };
  });
  console.log(
    JSON.stringify({ test: 'sheet-keyboard', usedSetVisibleSize, ...values })
  );
  expect(Number.parseFloat(values.virtualKeyboardHeight)).toBeGreaterThan(0);
  await shot(page, `sheet-above-keyboard-${test.info().project.name}`);
});

test('Back closes the menu first and keeps the URL', async ({ page }) => {
  const url = page.url();
  await page.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.locator('[data-mobile-web-menu]');
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu).not.toHaveAttribute('data-transitioning');
  await shot(page, `menu-footer-${test.info().project.name}`);

  const row = page.locator('[data-mobile-web-menu-profile]');
  const box = await row.boundingBox();
  console.log(JSON.stringify({ test: 'menu-footer', rowHeight: box?.height }));
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(row.locator('[data-mobile-web-menu-profile-name]')).toHaveText(
    'Alex Rivera'
  );
  await expect(row.locator('[data-mobile-web-menu-profile-email]')).toHaveText(
    'alex@example.com'
  );

  await page.goBack();
  await expect(menu).toBeHidden();
  expect(page.url()).toBe(url);
});

test('Back closes a bottom sheet first and keeps the URL', async ({ page }) => {
  const url = page.url();
  await page.getByRole('button', { name: 'Rename' }).click();
  const sheet = page.getByTestId('sheet');
  await expect(sheet).toBeInViewport({ ratio: 1 });
  await page.goBack();
  await expect(sheet).toBeHidden();
  expect(page.url()).toBe(url);
});

test('closing the menu itself leaves no extra Back step', async ({ page }) => {
  const length = await page.evaluate(() => history.length);
  await page.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.locator('[data-mobile-web-menu]');
  await expect(menu).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  // The pushed entry was popped: Back now leaves the page's own entry.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const state = history.state as Record<string, unknown> | null;
        return Array.isArray(state?.quewdSheets) ? state.quewdSheets.length : 0;
      })
    )
    .toBe(0);
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
});

test('the menu footer shows the real account avatar', async ({ page }) => {
  await page.getByRole('button', { name: 'Open menu' }).click();
  const row = page.locator('[data-mobile-web-menu-profile]');
  await expect(row).toBeInViewport({ ratio: 1 });
  // The real UserIcon renders the design-system Avatar, initials as fallback.
  const avatar = row.locator('[data-slot="avatar"]');
  await expect(avatar).toBeVisible();
  const box = await avatar.boundingBox();
  console.log(
    JSON.stringify({
      test: 'menu-avatar',
      text: await avatar.innerText(),
      width: box?.width,
    })
  );
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(30);
});

test('Tasks keeps its New task button; Notifications and Explore show no New', async ({
  page,
}) => {
  const create = page.locator('[data-page-create]');
  await page.locator('[data-show-page="tasks"]').click();
  await expect(create.getByRole('button', { name: 'New Quew' })).toBeVisible();
  await shot(page, `page-create-tasks-${test.info().project.name}`);

  for (const view of ['notifications', 'explore'] as const) {
    await page.locator(`[data-show-page="${view}"]`).click();
    await expect(create.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^New/ })).toHaveCount(0);
    await shot(page, `page-create-${view}-${test.info().project.name}`);
  }
});
