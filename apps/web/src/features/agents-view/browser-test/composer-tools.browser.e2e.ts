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

/** The image makers the server reports: one can run. */
const MAKERS = [
  {
    id: 'nano-banana',
    provider: 'google',
    modelId: 'x',
    label: 'Nano Banana',
    edits: true,
    available: true,
  },
];

async function open(page: Page) {
  // Only the person's connections and image makers answer; nothing reaches a service.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/connectors'))
      return route.fulfill({ json: CONNECTORS });
    if (path.endsWith('/images/makers')) return route.fulfill({ json: MAKERS });
    return route.fulfill({ status: 404, json: {} });
  });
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

test('/ keeps its groups and adds Quewd tools after connections', async ({
  page,
}, info) => {
  const box = await open(page);
  await page.keyboard.type('/');
  await expect(rows(page).first()).toBeVisible();
  expect(
    await rows(page).evaluateAll((all) =>
      all.map((row) => row.getAttribute('data-composer-tool'))
    )
  ).toEqual([
    'GenerateImage',
    'WebSearch',
    'WebFetch',
    'CreateDocument',
    'ExecuteCode',
  ]);
  // Connected apps stay in Connections, as before.
  await expect(page.getByText('Gmail', { exact: true })).toBeVisible();
  await expect(page.getByText('Slack', { exact: true })).toBeVisible();
  await shot(page, info.project.name, 'menu-open');

  // Filter as you type; Enter picks.
  await page.keyboard.type('web s');
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('Enter');
  const chips = box.locator('[data-tool-chip]');
  await expect(chips).toHaveCount(1);

  // A second tool, by tap or click.
  await page.keyboard.type('/imag');
  await rows(page).filter({ hasText: 'Create image' }).click();
  await expect(chips).toHaveCount(2);

  // A third, then Backspace takes it out again.
  await page.keyboard.type('/run');
  await page.keyboard.press('Enter');
  await expect(chips).toHaveCount(3);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(chips).toHaveCount(2);

  await page.keyboard.type('find a reference and make a poster from it');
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
    '<tool name="GenerateImage" kind="builtin" code="macro.images.generate()">Create image</tool>'
  );
  await expect(prompt).toContainText('Never quietly use a different tool');
  await shot(page, info.project.name, 'sent-message');
});

test('@ is unchanged: people and files only, no tools', async ({
  page,
}, info) => {
  const box = await open(page);
  await page.keyboard.type('@web');
  // The @ menu opens as before; people and files load from the server.
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-mention-item="tool"]')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
  await shot(page, info.project.name, 'at-menu');
  await page.keyboard.press('Escape');
  await expect(box.locator('[data-tool-chip]')).toHaveCount(0);
});

test('+ is unchanged: no tools group', async ({ page }, info) => {
  await open(page);
  await page
    .getByRole('button', { name: /add|attach|\+/i })
    .first()
    .click();
  // Its own rows, as before: attach, skills, connections.
  await expect(page.getByText('Add files').first()).toBeVisible();
  await expect(page.getByText('Web search')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
  await shot(page, info.project.name, 'plus-menu');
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
