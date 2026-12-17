import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

/*
 * A review link must show that file and no other, and nothing to someone
 * signed out. Runs against a served web build with every back end faked:
 * REVIEW_BASE_URL (a `vite preview` of the build), REVIEW_CLIP (a .webm).
 */
const BASE = process.env.REVIEW_BASE_URL ?? '';
const CLIP = process.env.REVIEW_CLIP ?? '';
const SHOTS = process.env.REVIEW_SHOTS_DIR;
const ID = 'cmxreviewfile0000000000001';
/** The newer draft of the same video: the link of ID must open this one. */
const NEWEST = 'cmxreviewfile0000000000002';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36';

test.skip(!BASE || !CLIP, 'REVIEW_BASE_URL and REVIEW_CLIP are needed');
test.use({ userAgent: MAC });

async function fake(page: Page, signedIn: boolean) {
  const asked: string[] = [];
  const launched: string[] = [];
  // The only trace a custom-scheme hand-over leaves in a headless browser.
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Page.enable');
  devtools.on('Page.frameRequestedNavigation', (event) => {
    if (event.url.startsWith('quewd:')) launched.push(event.url);
  });
  const origin = new URL(BASE).origin;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/app')) return route.continue();
    if (url.pathname.includes('/foreign_entity/by_source/quewd/')) {
      return signedIn
        ? route.fulfill({
            json: {
              metadata: {
                name: url.pathname.includes(NEWEST)
                  ? 'Sample cut v2.mp4'
                  : 'Sample cut v1.mp4',
                stack: [
                  [1, ID],
                  [2, NEWEST],
                ],
              },
            },
          })
        : route.fulfill({ status: 401, json: {} });
    }
    if (url.pathname.endsWith('/quewd/file-url')) {
      const id = url.searchParams.get('fileId') ?? '';
      asked.push(id);
      return signedIn
        ? route.fulfill({ json: { url: `${origin}/__media/${id}.webm` } })
        : route.fulfill({ status: 401, json: {} });
    }
    if (url.pathname.startsWith('/__media/'))
      return route.fulfill({
        contentType: 'video/webm',
        body: readFileSync(CLIP),
      });
    return route.fulfill({ status: signedIn ? 404 : 401, json: {} });
  });
  return { asked, launched };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

for (const [label, size] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`${label}: an old draft link plays the newest draft`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const seen = await fake(page, true);
    await page.goto(`${BASE}/app/review/${ID}`);
    const player = page.getByTestId('review-player');
    await expect(player).toHaveAttribute(
      'src',
      new RegExp(`/${NEWEST}\\.webm$`)
    );
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBeGreaterThan(0);
    expect(new Set(seen.asked)).toEqual(new Set([NEWEST]));
    await expect(page.getByRole('heading')).toHaveText('Sample cut v2.mp4');
    await expect.poll(() => seen.launched[0]).toBe(`quewd:///review/${ID}`);
    // Asking for draft 1 shows draft 1.
    await page.goto(`${BASE}/app/review/${ID}?v=1`);
    await expect(player).toHaveAttribute('src', new RegExp(`/${ID}\\.webm$`));
    await page.goto(`${BASE}/app/review/${ID}`);
    await expect(player).toHaveAttribute(
      'src',
      new RegExp(`/${NEWEST}\\.webm$`)
    );
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBeGreaterThan(0);
    await shot(page, `${label}-review`);
  });

  test(`${label}: signed out, nothing is shown`, async ({ page }) => {
    await page.setViewportSize(size);
    await fake(page, false);
    await page.goto(`${BASE}/app/review/${ID}`);
    const signIn = page.getByRole('button', { name: 'Sign in to watch' });
    await expect(signIn).toBeVisible();
    await expect(page.locator('video')).toHaveCount(0);
    await shot(page, `${label}-signed-out`);
    await signIn.click();
    await expect(page).toHaveURL(
      new RegExp(`/app/login\\?redirect=%2Freview%2F${ID}`)
    );
  });
}
