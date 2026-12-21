import { readFileSync } from 'node:fs';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';

/*
 * The client link end to end, on the real review routes: the owner makes a
 * link, a signed-out client comments, asks for revisions, then approves, and
 * only then downloads. Needs a served web build (REVIEW_BASE_URL), the review
 * routes over a test database (CLIENT_LINK_API, from the ignored
 * `serve_for_browser` test in crates/import_quewd/tests/review.rs) and a
 * .webm (REVIEW_CLIP). Nothing reaches a deployed back end.
 */
const BASE = process.env.REVIEW_BASE_URL ?? '';
const API = process.env.CLIENT_LINK_API ?? '';
const CLIP = process.env.REVIEW_CLIP ?? '';
const SHOTS = process.env.REVIEW_SHOTS_DIR;
const ID = 'cmxreviewfile0000000000001';
const OWNER = 'br-owner';

test.skip(
  !BASE || !API || !CLIP,
  'REVIEW_BASE_URL, CLIENT_LINK_API, REVIEW_CLIP'
);

/** Every API call goes to the local routes; the owner's carry their token. */
async function wire(context: BrowserContext, owner: boolean) {
  const downloads: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === new URL(BASE).origin &&
      !url.pathname.includes('/quewd/')
    )
      return route.continue();
    if (url.hostname.endsWith('r2.example.com')) {
      if (url.searchParams.has('response-content-disposition')) {
        downloads.push(url.toString());
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        contentType: 'video/webm',
        body: readFileSync(CLIP),
      });
    }
    if (url.pathname.includes('/foreign_entity/by_source/quewd/'))
      return route.fulfill(
        owner
          ? {
              json: {
                metadata: { name: 'Spring promo v1.webm', stack: [[1, ID]] },
              },
            }
          : { status: 401, json: {} }
      );
    // Playing the owner's own file is the review page's existing path.
    if (owner && url.pathname.endsWith('/quewd/file-url'))
      return route.fulfill({
        json: { url: 'https://media.r2.example.com/clips/spring-promo.webm' },
      });
    const at = url.pathname.indexOf('/quewd/');
    if (at >= 0) {
      const headers = { ...route.request().headers() };
      delete headers.authorization;
      if (owner) headers.authorization = `Bearer ${OWNER}`;
      const response = await route.fetch({
        url: `${API}${url.pathname.slice(at)}${url.search}`,
        headers,
      });
      return route.fulfill({ response });
    }
    return route.fulfill({ status: owner ? 404 : 401, json: {} });
  });
  if (owner)
    await context.addInitScript(() =>
      localStorage.setItem('quewd:login', 'true')
    );
  return downloads;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

for (const [label, size] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`${label}: a client comments, asks for changes, approves, then downloads`, async ({
    browser,
  }) => {
    const touch = label === 'phone';
    // Owner: make the link from the review page.
    const ownerContext = await browser.newContext({
      viewport: size,
      hasTouch: touch,
      isMobile: touch,
    });
    await ownerContext.grantPermissions(['clipboard-read', 'clipboard-write']);
    await wire(ownerContext, true);
    const owner = await ownerContext.newPage();
    await owner.goto(`${BASE}/app/review/${ID}`);
    await owner.getByTestId('review-share').click();
    await expect
      .poll(() => owner.evaluate(() => navigator.clipboard.readText()))
      .toContain('/app/share/');
    const link = await owner.evaluate(() => navigator.clipboard.readText());
    const token = link.split('/app/share/')[1] ?? '';
    expect(token.length).toBeGreaterThan(10);

    // Client: signed out, name only.
    const clientContext = await browser.newContext({
      viewport: size,
      hasTouch: touch,
      isMobile: touch,
    });
    const downloads = await wire(clientContext, false);
    const client = await clientContext.newPage();
    await client.goto(`${BASE}/app/share/${token}`);
    await expect(client.getByTestId('share-approve')).toBeVisible();
    await expect(client.getByTestId('share-download')).toHaveCount(0);
    // The player offers no download, picture-in-picture or context menu.
    const player = client.getByTestId('share-player');
    await expect(player).toHaveAttribute('controlslist', /nodownload/);
    await expect(player).toHaveAttribute('disablepictureinpicture', '');
    expect(
      await player.evaluate(
        (v) =>
          !v.dispatchEvent(
            new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
          )
      )
    ).toBe(true);
    // Playback links live 15 minutes.
    expect(await player.getAttribute('src')).toContain('X-Amz-Expires=900');
    await expect(client.getByTestId('share-download-locked')).toBeVisible();
    await expect(client.getByTestId('share-signup')).toBeVisible();
    // The server refuses a download before approval, whatever the page shows.
    const early = await clientContext.request.get(
      `${API}/quewd/share/${token}/download`
    );
    expect(early.status()).toBe(403);
    await shot(client, `${label}-client-open`);

    await client.getByTestId('share-guest-name').fill('Dana Example');
    await client.getByTestId('share-comment-input').fill('Brighter logo here');
    await client.getByTestId('share-comment-send').click();
    await expect(client.getByTestId('share-comment')).toContainText(
      'Brighter logo here'
    );

    // Revisions need a note.
    await client.getByTestId('share-revise').click();
    const confirm = client.getByTestId('share-decision-confirm');
    await expect(confirm).toBeDisabled();
    await shot(client, `${label}-client-revise-dialog`);
    await client.getByTestId('share-decision-note').fill('Swap the end card');
    await confirm.click();
    await expect(client.getByTestId('share-revisions')).toContainText(
      'Revisions requested by Dana Example'
    );
    await expect(client.getByTestId('share-note')).toHaveText(
      'Swap the end card'
    );
    await expect(client.getByTestId('share-download')).toHaveCount(0);
    await shot(client, `${label}-client-revisions`);

    // The owner sees the comment and the request.
    await owner.reload();
    await expect(owner.getByTestId('review-comment')).toContainText(
      'Brighter logo here'
    );
    await expect(owner.getByTestId('review-client-revisions')).toContainText(
      'Revisions requested by Dana Example'
    );
    await expect(owner.getByTestId('review-client-note')).toHaveText(
      'Swap the end card'
    );
    await shot(owner, `${label}-owner-revisions`);

    // Approve: final, and the download opens.
    await client.getByTestId('share-approve').click();
    await client.getByTestId('share-decision-note').fill('Looks great');
    await client.getByTestId('share-decision-confirm').click();
    await expect(client.getByTestId('share-approved')).toContainText(
      'Approved by Dana Example'
    );
    await expect(client.getByTestId('share-approve')).toHaveCount(0);
    await expect(client.getByTestId('share-revise')).toHaveCount(0);
    await client.getByTestId('share-download').click();
    await expect.poll(() => downloads.length).toBe(1);
    expect(downloads[0]).toContain('response-content-disposition=attachment');
    await expect(client.getByTestId('share-note')).toHaveText('Looks great');
    await shot(client, `${label}-client-approved`);

    await owner.reload();
    await expect(owner.getByTestId('review-client-approved')).toContainText(
      'Approved by Dana Example'
    );
    await expect(owner.getByTestId('review-client-note')).toHaveText(
      'Looks great'
    );
    await shot(owner, `${label}-owner-approved`);

    await ownerContext.close();
    await clientContext.close();
  });
}
