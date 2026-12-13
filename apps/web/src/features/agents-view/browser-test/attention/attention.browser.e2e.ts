import { expect, type Page, test } from '@playwright/test';

const PAGE = '/src/features/agents-view/browser-test/attention/index.html';
/** Where screenshots go; the proof folder when one is given. */
const SHOTS = process.env.ATTENTION_SHOTS_DIR ?? 'test-results';

async function sectionRows(page: Page, label: string) {
  return page
    .getByRole('region', { name: label })
    .locator('[data-agent-session-row]')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-agent-session-row'))
    );
}

test('sections order by activity and each row shows its one state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await expect(page.getByRole('region', { name: 'Favorites' })).toBeVisible();

  // Needs you at once (permission, question); Stopped only past 30 minutes.
  expect(await sectionRows(page, 'Waiting on you')).toEqual([
    'permission',
    'question',
    'stopped-old',
  ]);
  expect(await sectionRows(page, 'Favorites')).toEqual([
    'pin-captions',
    'pin-build',
  ]);
  expect(await sectionRows(page, 'Conversations')).toEqual([
    'working',
    'stopped-new',
    'done',
    'past',
  ]);

  // Blue while the chat spoke last; not while working, blocked or long idle.
  const title = (id: string) =>
    page.locator(`[data-agent-session-row="${id}"] .truncate.text-accent`);
  await expect(title('done')).toContainText(/^\d\d\.\d\d\.\d\d Site look/);
  for (const id of ['working', 'permission', 'past'])
    await expect(title(id)).toHaveCount(0);
  const start = (id: string) =>
    page.locator(
      `[data-agent-session-row="${id}"] [data-conversation-start-time]`
    );
  await expect(start('done')).toHaveText(/^\d{1,2}:\d\d[AP]M$/);

  const attention = (id: string) =>
    page.locator(`[data-agent-session-row="${id}"] [data-attention]`);
  await expect(attention('permission')).toContainText('Needs you');
  await expect(attention('question')).toContainText('Needs you');
  await expect(attention('stopped-old')).toContainText('Stopped');
  await expect(attention('stopped-old')).toContainText('2');
  await expect(attention('stopped-new')).toContainText('Stopped');
  await expect(attention('working')).toHaveCount(0);
  await expect(attention('done')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/desktop-sessions.png` });

  // The agent posts in the older pinned session: it moves to the top.
  await page.evaluate(() => window.agentPosts('pin-build'));
  await expect
    .poll(() => sectionRows(page, 'Favorites'))
    .toEqual(['pin-build', 'pin-captions']);
  await page.screenshot({ path: `${SHOTS}/desktop-pinned-moved-up.png` });

  // Opening a Stopped session makes it Done and takes it off Waiting on you.
  await page.evaluate(() => window.openSession('stopped-old'));
  await expect
    .poll(() => sectionRows(page, 'Waiting on you'))
    .toEqual(['permission', 'question']);
  await expect(attention('stopped-old')).toHaveCount(0);
  // Opening it is not replying: it stays blue.
  await expect(title('stopped-old')).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/desktop-opened-is-done.png` });
});

test('phone width keeps the label and count readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${PAGE}?phone`);
  await expect(page.getByRole('region', { name: 'Favorites' })).toBeVisible();
  await expect(
    page.locator('[data-agent-session-row="question"] [data-attention]')
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/phone-sessions.png` });
});
