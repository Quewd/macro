import { expect, type Page, test } from '@playwright/test';

test.setTimeout(90_000);

const PROOF = process.env.SECTIONS_PROOF_DIR;
const shot = async (page: Page, name: string) => {
  if (PROOF)
    await page.screenshot({
      path: `${PROOF}/${test.info().project.name === 'phone' ? '390' : '1440'}-${name}.png`,
    });
};

type ServerDoc = {
  version: number;
  doc: {
    sections: { id: string; name: string; sort: string; collapsed: boolean }[];
    placements: Record<
      string,
      { section: string | null; by: string; suggested?: boolean }
    >;
  };
};
const server = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __server: () => { state: unknown } }).__server()
        .state
  ) as Promise<ServerDoc>;
const sectionBlock = (page: Page, name: string) =>
  page.locator('[data-conversation-section]').filter({ hasText: name }).first();
const menuButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `Options for ${name}` });
const titlesIn = (page: Page, name: string) =>
  sectionBlock(page, name)
    .locator(
      '[data-section-row] button[aria-label]:not([data-move-to-section])'
    )
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? ''));

test('sections: show, show more, menu, sort, mark read, collapse dot, rename, new, remove', async ({
  page,
  isMobile,
}) => {
  await page.goto('/sections.html');
  const client = sectionBlock(page, 'Client Production');
  await expect(client).toBeVisible({ timeout: 30_000 });
  await expect(sectionBlock(page, 'Production History')).toBeVisible();

  // Ten rows, then Show more.
  await expect(client.locator('[data-section-row]')).toHaveCount(10);
  await client.getByText('Client Production').first().hover();
  await page.waitForTimeout(400);
  await shot(page, 'sections');
  await client.locator('[data-section-show-more]').click();
  await expect(client.locator('[data-section-row]')).toHaveCount(13);
  await client.locator('[data-section-show-more]').click();
  await expect(client.locator('[data-section-row]')).toHaveCount(10);

  // The "..." menu, with the Sort by submenu.
  await menuButton(page, 'Client Production').click();
  for (const item of [
    'Rename',
    'Sort by',
    'Mark all as read',
    'Archive chats',
    'New section',
    'Remove section',
  ])
    await expect(page.getByText(item, { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'menu-open');
  if (!isMobile) await page.getByRole('menuitem', { name: 'Sort by' }).hover();
  await expect(
    page.getByRole('menuitemradio', { name: 'Recent activity' })
  ).toBeVisible();
  await expect(
    page.getByRole('menuitemradio', { name: 'Date created' })
  ).toBeVisible();
  await shot(page, 'sort-by');
  await page.getByRole('menuitemradio', { name: 'Name' }).click();
  await client.locator('[data-section-show-more]').click();
  const sorted = await titlesIn(page, 'Client Production');
  expect(sorted[0]).toBe('B-roll list for the kitchen client');
  expect([...sorted].sort((a, b) => a.localeCompare(b))).toEqual(sorted);

  // It reached the server.
  await expect
    .poll(async () => (await server(page)).doc.sections[0]?.sort)
    .toBe('name');

  // A collapsed section with unread chats shows a dot.
  const history = sectionBlock(page, 'Production History');
  await history
    .getByRole('button', { name: 'Collapse Production History' })
    .click();
  await expect(history.locator('[data-section-unread]')).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'collapsed-with-unread-dot');
  await history
    .getByRole('button', { name: 'Expand Production History' })
    .click();

  // Mark all as read clears the dots of the section's chats.
  await menuButton(page, 'Production History').click();
  await page.getByRole('menuitem', { name: 'Mark all as read' }).click();
  await history
    .getByRole('button', { name: 'Collapse Production History' })
    .click();
  await expect(history.locator('[data-section-unread]')).toHaveCount(0);
  await history
    .getByRole('button', { name: 'Expand Production History' })
    .click();

  // Rename.
  await menuButton(page, 'Production History').click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page
    .getByRole('textbox', { name: 'Section name' })
    .fill('Archive of Work');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(sectionBlock(page, 'Archive of Work')).toBeVisible();
  await expect
    .poll(async () => (await server(page)).doc.sections.map((s) => s.name))
    .toContain('Archive of Work');

  // New section from the menu, then remove it.
  await menuButton(page, 'Archive of Work').click();
  await page.getByRole('menuitem', { name: 'New section' }).click();
  await page.getByRole('textbox', { name: 'Section name' }).fill('Ideas');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(sectionBlock(page, 'Ideas')).toBeVisible();
  await expect(sectionBlock(page, 'Ideas')).toContainText('Drag chats here');
  await menuButton(page, 'Ideas').click();
  await page.getByRole('menuitem', { name: 'Remove section' }).click();
  await expect(sectionBlock(page, 'Ideas')).toHaveCount(0);
  await expect
    .poll(async () => (await server(page)).doc.sections.map((s) => s.name))
    .toEqual(['Client Production', 'Archive of Work']);
});

test('auto-organize: new threads are filed as suggestions that can be undone', async ({
  page,
}) => {
  await page.goto('/sections.html');
  await expect(sectionBlock(page, 'Client Production')).toBeVisible({
    timeout: 30_000,
  });
  const before = await server(page);
  await page.evaluate(() =>
    (window as unknown as { __addThreads: (t: string[]) => void }).__addThreads(
      [
        'Invoice for Acme',
        'Recipe: lemon bars',
        'Dinner ideas for Friday',
        'Bake sale planning',
      ]
    )
  );
  // One fits an existing section; three share a new topic.
  const suggestion = sectionBlock(page, 'Client Production').locator(
    '[data-suggestion]'
  );
  await expect(suggestion).toHaveCount(1, { timeout: 15_000 });
  await expect(suggestion).toContainText('Suggested: Client Production');
  const recipes = sectionBlock(page, 'Recipes');
  await expect(recipes).toBeVisible();
  await expect(recipes.locator('[data-suggestion]')).toHaveCount(3);
  await shot(page, 'auto-placed-undo');

  // Threads the user placed are untouched.
  const after = await server(page);
  for (const [identity, placement] of Object.entries(before.doc.placements))
    expect(after.doc.placements[identity]).toEqual(placement);

  // Undo puts the invoice thread back in Recent, and it stays there.
  await suggestion.getByRole('button', { name: 'Undo' }).click();
  await expect(
    page
      .locator('[data-conversation-recent]')
      .getByRole('button', { name: 'Invoice for Acme', exact: true })
  ).toBeVisible();
  await expect(
    sectionBlock(page, 'Client Production').locator('[data-suggestion]')
  ).toHaveCount(0);
  const calls = () =>
    page.evaluate(
      () => (window as unknown as { __modelCalls?: number }).__modelCalls ?? 0
    );
  const callsAfterUndo = await calls();
  await page.waitForTimeout(800);
  expect(await calls()).toBe(callsAfterUndo);

  // Keep makes a suggestion the user's own.
  await recipes
    .locator('[data-suggestion]')
    .first()
    .getByRole('button', { name: 'Keep' })
    .click();
  await expect(recipes.locator('[data-suggestion]')).toHaveCount(2);
});

test('move by drag or menu; a section pencil starts a chat that lands in it', async ({
  page,
  isMobile,
}) => {
  await page.goto('/sections.html');
  await expect(sectionBlock(page, 'Client Production')).toBeVisible({
    timeout: 30_000,
  });
  const free = page
    .locator('[data-conversation-recent]')
    .getByRole('button', { name: 'Weekend plans', exact: true });
  if (isMobile) {
    await page
      .getByRole('button', { name: 'Move Weekend plans to a section' })
      .click();
    await page.getByRole('menuitem', { name: 'Production History' }).click();
  } else {
    await free.dragTo(sectionBlock(page, 'Production History'));
  }
  await expect(
    sectionBlock(page, 'Production History').getByRole('button', {
      name: 'Weekend plans',
      exact: true,
    })
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (await server(page)).doc.placements['agent_session:free2']?.section
    )
    .toBe('history');

  await page
    .getByRole('button', { name: 'New chat in Production History' })
    .click({ force: true });
  await expect(
    sectionBlock(page, 'Production History').getByRole('button', {
      name: 'Fresh chat 1',
      exact: true,
    })
  ).toBeVisible({ timeout: 10_000 });
});

test('with no sections the list is unchanged and a first section can be made', async ({
  page,
}) => {
  await page.goto('/sections.html?seed=empty');
  await expect(
    page.getByRole('button', { name: 'Weekend plans', exact: true })
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-conversation-section]')).toHaveCount(0);
  await page.locator('[data-new-section]').click();
  await page.getByRole('textbox', { name: 'Section name' }).fill('First');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(sectionBlock(page, 'First')).toBeVisible();
  await expect
    .poll(async () => (await server(page)).doc.sections.map((s) => s.name))
    .toEqual(['First']);
});
