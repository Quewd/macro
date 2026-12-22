import { expect, type Page, test } from '@playwright/test';

/** The signed-in person's own connections, as the server lists them. */
const CONNECTORS = [
  ['app/gmail', 'Gmail', 'gmail', 'connected'],
  ['app/slack', 'Slack', 'slack', 'connected'],
  ['app/higgsfield', 'Higgsfield', 'higgsfield', 'notConnected'],
].map(([key, name, slug, status]) => ({
  key,
  name,
  status,
  mcp: true,
  api: true,
  connectable: true,
  importAvailable: false,
  target: { type: 'app', slug },
}));

// The first page load waits for Vite to bundle the composer.
test.setTimeout(120_000);

// Set to save the screenshots used as proof.
const SHOTS = process.env.COMPOSER_TOOLS_SHOTS;

async function open(page: Page) {
  // Only the person's connection list answers; nothing reaches a service.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) =>
    new URL(route.request().url()).pathname.endsWith('/connectors')
      ? route.fulfill({ json: CONNECTORS })
      : route.fulfill({ status: 404, json: {} })
  );
  await page.goto('/composer-tools.html', { timeout: 90_000 });
  const box = page.getByRole('textbox');
  await box.click();
  return box;
}

const shot = async (page: Page, project: string, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${project}-${name}.png` });
};

const rows = (page: Page) => page.locator('[data-composer-tool]');

/** Send, agreeing to the one-time AI notice the first time it shows. */
async function send(page: Page) {
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const agree = page.getByRole('button', { name: 'Agree and continue' });
  await expect(agree.or(page.getByTestId('sent').first())).toBeVisible();
  if (await agree.isVisible()) await agree.click();
  await expect(page.getByTestId('sent').last()).toBeVisible();
}

test('/ lists tools first; picks become chips iQ is told to use', async ({
  page,
}, info) => {
  const box = await open(page);
  await page.keyboard.type('/');
  await expect(rows(page).filter({ hasText: 'Gmail' })).toBeVisible();
  expect(
    await rows(page).evaluateAll((all) =>
      all.map((row) => row.getAttribute('data-composer-tool'))
    )
  ).toEqual([
    'WebSearch',
    'WebFetch',
    'CreateDocument',
    'ExecuteCode',
    'app/gmail',
    'app/slack',
    'app/higgsfield',
  ]);
  await expect(page.getByText('Connect Higgsfield')).toBeVisible();
  await shot(page, info.project.name, 'menu-open');

  // Filter as you type; Enter picks.
  await page.keyboard.type('web s');
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('Enter');
  const chips = box.locator('[data-tool-chip]');
  await expect(chips).toHaveCount(1);

  // A second tool, by tap or click.
  await page.keyboard.type('/gma');
  await rows(page).filter({ hasText: 'Gmail' }).click();
  await expect(chips).toHaveCount(2);

  // A third, then Backspace takes it out again.
  await page.keyboard.type('/run');
  await page.keyboard.press('Enter');
  await expect(chips).toHaveCount(3);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(chips).toHaveCount(2);

  await page.keyboard.type('find my latest invoice and email it to me');
  await shot(page, info.project.name, 'chips-in-box');

  await send(page);
  const sent = page.getByTestId('sent');
  await expect(sent.locator('[data-tool-chip]')).toHaveCount(2);
  const prompt = page.getByTestId('prompt');
  await prompt.locator('summary').click();
  await expect(prompt).toContainText('<tagged_tools>');
  await expect(prompt).toContainText(
    '<tool name="WebSearch" kind="builtin" code="macro.web.search()">Web search</tool>'
  );
  await expect(prompt).toContainText(
    '<tool name="app/gmail" kind="app">Gmail</tool>'
  );
  await expect(prompt).toContainText('Never quietly use a different tool');
  await shot(page, info.project.name, 'sent-message');
});

test('@ finds tools after people and files', async ({ page }, info) => {
  await open(page);
  await page.keyboard.type('@sla');
  await expect(rows(page)).toHaveCount(0);
  const tools = page.locator('[data-mention-item="tool"]');
  await expect(tools).toHaveCount(1);
  await expect(tools).toHaveText(/Slack/);
  await shot(page, info.project.name, 'at-menu');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('textbox').locator('[data-tool-chip="app/slack"]')
  ).toHaveCount(1);
});

test('+ offers the tools and inserts a chip', async ({ page }, info) => {
  const box = await open(page);
  await page
    .getByRole('button', { name: /add|attach|\+/i })
    .first()
    .click();
  const search = page
    .getByRole('menuitem', { name: 'Web search' })
    .or(page.getByRole('button', { name: 'Web search' }));
  await expect(search.first()).toBeVisible();
  await shot(page, info.project.name, 'plus-menu');
  await search.first().click();
  await expect(box.locator('[data-tool-chip="WebSearch"]')).toHaveCount(1);
});

test('Escape closes the menu and plain words stay plain', async ({ page }) => {
  await open(page);
  await page.keyboard.type('/');
  await expect(rows(page).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Use web search for this');
  await send(page);
  await expect(page.getByTestId('sent')).toContainText('Use web search');
  await page.getByTestId('prompt').locator('summary').click();
  await expect(page.getByTestId('prompt')).not.toContainText('<tagged_tools>');
});
