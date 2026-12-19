import { expect, type Page, test } from '@playwright/test';

const FIXTURE = '/src/lib/core/email-link/browser-test/account-chooser.html';
const ICLOUD_ATTEMPT = '0193a0b0-0000-7000-8000-000000000001';
// Proof runs save screenshots at a chosen width: `CONNECT_ACCOUNTS_SHOTS=<path
// prefix> CONNECT_ACCOUNTS_WIDTH=390`.
const SHOTS = process.env.CONNECT_ACCOUNTS_SHOTS;
const WIDTH = Number(process.env.CONNECT_ACCOUNTS_WIDTH ?? 0);

// A bearer token the client reads as unexpired; the fake auth service accepts it.
const TOKEN = [
  'e30',
  Buffer.from(JSON.stringify({ exp: 4_102_444_800 })).toString('base64'),
  'signature',
].join('.');

/**
 * Opens the fixture over a fake auth service that offers Gmail and Outlook,
 * and returns the consent starts the page asked for.
 */
async function open(
  page: Page,
  options: { icloud?: boolean; gmailOnly?: boolean } = {}
) {
  const consentStarts: string[] = [];
  await page.routeWebSocket('**', (socket) => socket.close());
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const cors = {
      'access-control-allow-origin': route.request().headers().origin ?? '*',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'authorization, content-type',
    };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    if (url.pathname.endsWith('/jwt/macro_api_token')) {
      await route.fulfill({ headers: cors, json: { macro_api_token: TOKEN } });
      return;
    }
    if (url.pathname.endsWith('/link/email/providers')) {
      await route.fulfill({
        headers: cors,
        json: {
          gmail: true,
          outlook: !options.gmailOnly,
          icloud: options.icloud === true,
        },
      });
      return;
    }
    if (url.pathname.endsWith('/link/icloud')) {
      consentStarts.push('/link/icloud');
      const body = route.request().postDataJSON() as { app_password: string };
      // The fake Apple accepts only the password the test types second.
      if (body.app_password !== 'abcd-efgh-ijkl-mnop') {
        await route.fulfill({ status: 422, headers: cors, json: {} });
        return;
      }
      await route.fulfill({ headers: cors, json: { link_id: ICLOUD_ATTEMPT } });
      return;
    }
    if (url.pathname.endsWith('/email/init')) {
      consentStarts.push(`/email/init?${url.searchParams.toString()}`);
      await route.fulfill({ headers: cors, json: { link_id: ICLOUD_ATTEMPT } });
      return;
    }
    if (/\/link\/(gmail|outlook)$/.test(url.pathname))
      consentStarts.push(url.pathname);
    // The dev server proxies this prefix to the hosted dev backend.
    if (
      url.hostname !== 'localhost' ||
      url.pathname.startsWith('/__macro_dev/')
    ) {
      await route.abort();
      return;
    }
    await route.fulfill({ response: await route.fetch() });
  });
  await page.goto(FIXTURE);
  await expect(page.getByRole('button', { name: 'From Calendar' })).toBeVisible(
    { timeout: 180_000 }
  );
  return consentStarts;
}

test('titles the chooser for the calendar when a calendar entry point opens it', async ({
  page,
}) => {
  const consentStarts = await open(page);
  await page.getByRole('button', { name: 'From Calendar' }).click();
  const chooser = page.getByRole('dialog');
  await expect(chooser.getByRole('heading')).toHaveText('Connect calendar');
  await expect(chooser.getByRole('button', { name: /Outlook/ })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(chooser).toBeHidden();
  await expect(page.getByTestId('ended')).toHaveText('1');
  expect(new URL(page.url()).pathname).toBe(FIXTURE);
  expect(consentStarts).toEqual([]);
});

test("keeps the composer's Connect Google titled for email, though it asks for the calendar too", async ({
  page,
}) => {
  const consentStarts = await open(page);
  await page.getByRole('button', { name: 'From the composer' }).click();
  const chooser = page.getByRole('dialog');
  await expect(chooser.getByRole('heading')).toHaveText('Connect email');

  await chooser.getByRole('button', { name: 'Cancel' }).click();
  await expect(chooser).toBeHidden();
  await expect(page.getByTestId('ended')).toHaveText('1');
  expect(new URL(page.url()).pathname).toBe(FIXTURE);
  expect(consentStarts).toEqual([]);
});

for (const [row, start] of [
  ['Gmail', '/link/gmail'],
  ['Outlook / Microsoft 365', '/link/outlook'],
] as const) {
  test(`starts the ${row} consent from its row`, async ({ page }) => {
    const consentStarts = await open(page);
    await page.getByRole('button', { name: 'From the composer' }).click();
    const chooser = page.getByRole('dialog');

    await chooser.getByRole('button', { name: row, exact: true }).click();
    if (row === 'Gmail')
      await page.getByRole('button', { name: 'Continue to Google' }).click();

    await expect
      .poll(() => consentStarts.some((path) => path.endsWith(start)))
      .toBe(true);
  });
}

test('explains iCloud without starting a consent or asking for anything', async ({
  page,
}) => {
  const consentStarts = await open(page);
  await page.getByRole('button', { name: 'From the composer' }).click();
  const chooser = page.getByRole('dialog');

  await chooser.getByRole('button', { name: 'iCloud', exact: true }).click();

  await expect(chooser.getByRole('heading')).toHaveText('Connect iCloud Mail');
  await expect(chooser.locator('input, textarea')).toHaveCount(0);
  await expect(
    chooser.getByRole('button', { name: 'Choose another provider' })
  ).toBeFocused();

  await chooser
    .getByRole('button', { name: 'Choose another provider' })
    .click();
  await expect(chooser.getByRole('heading')).toHaveText('Connect email');
  await expect(
    chooser.getByRole('button', { name: 'iCloud', exact: true })
  ).toBeFocused();
  expect(consentStarts).toEqual([]);
});

test('connects iCloud with an app-specific password once the server offers it', async ({
  page,
}) => {
  if (WIDTH) await page.setViewportSize({ width: WIDTH, height: 844 });
  const starts = await open(page, { icloud: true });
  await page.getByRole('button', { name: 'Add an inbox' }).click();
  const chooser = page.getByRole('dialog');
  await expect(
    chooser.getByRole('button', { name: 'iCloud', exact: true })
  ).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}-chooser.png` });

  await chooser.getByRole('button', { name: 'iCloud', exact: true }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByRole('heading')).toHaveText('Connect iCloud Mail');
  await form.getByLabel('iCloud Mail address').fill('someone@example.com');
  await form.getByLabel('App-specific password').fill('wxyz-wxyz-wxyz-wxyz');
  await form.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('didn’t accept');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}-refused.png` });
  expect(starts).toEqual(['/link/icloud']);

  await form.getByLabel('App-specific password').fill('abcd-efgh-ijkl-mnop');
  await form.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(() => starts)
    .toEqual([
      '/link/icloud',
      '/link/icloud',
      `/email/init?link_id=${ICLOUD_ATTEMPT}`,
    ]);
});

// Google requires the app to say what it takes before its own consent screen,
// so no entry point may reach `/link/gmail` without this notice.
for (const [entry, options, takes] of [
  ['From onboarding', {}, 'Your mail and contacts'],
  ['Turn on calendar', {}, 'Your calendars and events'],
  ['Add an inbox', { gmailOnly: true }, 'Your mail and contacts'],
  ['From Calendar', { gmailOnly: true }, 'Your calendars and events'],
] as const) {
  test(`says what Quewd takes before Google opens: ${entry}`, async ({
    page,
  }) => {
    if (WIDTH) await page.setViewportSize({ width: WIDTH, height: 844 });
    const starts = await open(page, options);
    await page.getByRole('button', { name: entry }).click();

    const notice = page.getByRole('dialog', {
      name: 'Before you go to Google',
    });
    await expect(notice).toContainText(takes);
    await expect(notice).toContainText('AI provider');
    await expect(
      notice.getByRole('link', { name: 'Privacy Policy' })
    ).toHaveAttribute('href', 'https://quewd.com/app/privacy');
    if (SHOTS)
      await page.screenshot({
        path: `${SHOTS}-${entry.replaceAll(' ', '-')}.png`,
      });
    expect(starts).toEqual([]);

    await notice.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('ended')).toHaveText('1');
    expect(starts).toEqual([]);

    await page.getByRole('button', { name: entry }).click();
    await notice.getByRole('button', { name: 'Continue to Google' }).click();
    await expect
      .poll(() => starts.some((path) => path.endsWith('/link/gmail')))
      .toBe(true);
  });
}

test('shows no Google notice for a connection to Microsoft', async ({
  page,
}) => {
  const starts = await open(page);
  await page.getByRole('button', { name: 'Add an inbox' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Outlook / Microsoft 365', exact: true })
    .click();
  await expect
    .poll(() => starts.some((path) => path.endsWith('/link/outlook')))
    .toBe(true);
  await expect(page.getByRole('dialog')).toBeHidden();
});
