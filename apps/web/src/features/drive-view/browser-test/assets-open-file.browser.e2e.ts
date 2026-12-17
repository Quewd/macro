import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const HTML = '/src/features/drive-view/browser-test/drive-redesign.html';
const SHOTS = process.env.ASSETS_SHOTS_DIR;
const MEDIA = process.env.THUMB_MEDIA_DIR ?? '';

test.skip(!MEDIA, 'THUMB_MEDIA_DIR holds the sample picture and clip');
test.describe.configure({ timeout: 180_000 });

type Serve = 'clip' | 'hevc' | 'broken' | 'refused';

/** Opens Sample Studio, a folder of made-up videos, with its files served as asked. */
async function openFolder(page: Page, serve: { as: Serve }, phone = false) {
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('quewd:login', 'true');
  });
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
  await page.route('**/quewd/file-url*', (route) =>
    serve.as === 'refused'
      ? route.fulfill({ status: 404, json: {} })
      : route.fulfill({
          json: { url: `${new URL(page.url()).origin}/__media/${serve.as}` },
        })
  );
  await page.route('**/__media/**', (route) =>
    route.fulfill(
      route.request().url().endsWith('clip')
        ? {
            contentType: 'video/webm',
            body: readFileSync(`${MEDIA}/clip.webm`),
          }
        : route.request().url().endsWith('hevc')
          ? {
              contentType: 'video/mp4',
              body: readFileSync(`${MEDIA}/hevc.mp4`),
            }
          : { contentType: 'video/mp4', body: 'not a video' }
    )
  );
  await page.goto(
    `${HTML}?${phone ? 'sidebar' : 'panel'}&closed&theme=dark&quewd=tree`
  );
  const side = page.locator(phone ? 'body' : '[data-ui="side-panel"]');
  const button = (name: string) =>
    side.getByRole('button', { name, exact: true });
  if (phone)
    await button('Show navigation').first().click({ timeout: 120_000 });
  else await button('Expand Assets').click({ timeout: 120_000 });
  await button('Expand Projects').click();
  await button('Sample Studio').click();
  const file = page.getByText(/^Clip \d+\.mp4$/);
  await expect(file.first()).toBeVisible();
  return file.first();
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

for (const [label, size] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`${label}: a click plays an imported video in the app`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize(size);
    const file = await openFolder(page, { as: 'clip' }, label === 'phone');
    const name = (await file.textContent()) ?? '';
    await file.click();
    const viewer = page.getByRole('dialog', { name });
    const video = viewer.locator('video');
    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(1);
    await shot(page, `${label}-viewer`);
    expect(context.pages()).toHaveLength(1);
    if (label === 'desktop') {
      // The next file of the folder, and back.
      await viewer.getByRole('button', { name: 'Next media' }).click();
      const next = page
        .getByRole('dialog')
        .filter({ hasNot: page.getByText(name, { exact: true }) });
      await expect(page.getByRole('dialog')).not.toHaveAccessibleName(name);
      await expect(next.locator('video')).toBeVisible();
      await page.getByRole('button', { name: 'Previous media' }).click();
      await expect(viewer).toBeVisible();
      // The arrows step too, and Escape still works after a step.
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('dialog')).not.toHaveAccessibleName(name);
      await page.keyboard.press('ArrowLeft');
      await expect(viewer).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(file).toBeVisible();
  });
}

test('a video the browser cannot play says so and can still be opened', async ({
  page,
  context,
}) => {
  const file = await openFolder(page, { as: 'broken' });
  await file.click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('alert')).toContainText('can’t be shown here');
  await shot(page, 'desktop-viewer-cannot-play');
  const opened = context.waitForEvent('page');
  await viewer.getByRole('button', { name: 'Open in browser' }).last().click();
  expect((await opened).url()).toContain('/__media/broken');
});

test('a file whose address fails says so, and Try again works', async ({
  page,
}) => {
  const serve: { as: Serve } = { as: 'refused' };
  const file = await openFolder(page, serve);
  await file.click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('alert')).toContainText('couldn’t be opened');
  await shot(page, 'desktop-viewer-failed');
  serve.as = 'clip';
  await viewer.getByRole('button', { name: 'Try again' }).click();
  await expect(viewer.locator('video')).toBeVisible();
});

test('HEVC plays where the engine can, and otherwise says so', async ({
  page,
  browserName,
}) => {
  const file = await openFolder(page, { as: 'hevc' });
  await file.click();
  const viewer = page.getByRole('dialog');
  const played = viewer
    .locator('video')
    .evaluate(
      (v: HTMLVideoElement) =>
        new Promise<boolean>((done) => {
          if (v.readyState > 1) done(true);
          v.addEventListener('loadeddata', () => done(true));
          v.addEventListener('error', () => done(false));
        })
    )
    .catch(() => false);
  const outcome = await Promise.race([
    played.then((ok) => (ok ? 'plays' : 'error')),
    viewer
      .getByRole('alert')
      .waitFor()
      .then(() => 'says so'),
  ]);
  console.log(`HEVC in ${browserName}: ${outcome}`);
  if (browserName === 'webkit') expect(outcome).toBe('plays');
  else if (outcome !== 'plays')
    await expect(viewer.getByRole('alert')).toContainText(
      'can’t be shown here'
    );
  await shot(page, `${browserName}-hevc`);
});
