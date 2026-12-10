import { expect, test } from '@playwright/test';

const SHOTS = process.env.SHARE_PANEL_SHOTS;
const LINK_SCOPE_LABELS = [
  'Only people with access',
  'Anyone with the link',
  'Team members with the link',
];

test('the Share panel: tabs, Copy Link in the Link tab, same permission calls', async ({
  page,
}, info) => {
  await page.route(
    (url) => url.hostname !== '127.0.0.1',
    (route) => route.abort()
  );
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 300_000 });
  const phone = info.project.name === 'phone';
  const shot = async (name: string) => {
    if (SHOTS)
      await page.screenshot({
        path: `${SHOTS}/${info.project.name}-${name}.png`,
      });
  };

  // One panel with the tab strip, opening on Share.
  await expect(page.getByText('Fix the menu').first()).toBeVisible({
    timeout: 90_000,
  });
  for (const name of ['Share', 'People', 'Link']) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  if (!phone) await expect(page.locator('[data-share-panel]')).toHaveCount(1);
  await shot('1-share');

  // People: who has access, with each level control.
  await page.getByText('People', { exact: true }).first().click();
  await expect(page.getByText('Owner', { exact: true }).first()).toBeVisible();
  await shot('2-people');

  // Link: scope, access level and Copy Link live here.
  await page.getByText('Link', { exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Copy Link' })).toBeVisible();
  await shot('3-link');

  // Every link-scope option reads in full: no label is clipped by its row,
  // its frame or the panel, at any width.
  const clipped = await page.evaluate((labels) => {
    const found: string[] = [];
    for (const label of labels) {
      const group = document.querySelector('[aria-label="Link sharing scope"]');
      if (!group) return ['Link sharing scope: missing'];
      const walker = document.createTreeWalker(group, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node && node.textContent?.trim() !== label)
        node = walker.nextNode();
      if (!node) {
        found.push(`${label}: missing`);
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      for (
        let box = node.parentElement;
        box && box !== document.body;
        box = box.parentElement
      ) {
        const style = getComputedStyle(box);
        const clips =
          style.overflowX !== 'visible' || style.textOverflow === 'ellipsis';
        if (!clips) continue;
        const frame = box.getBoundingClientRect();
        if (text.left < frame.left - 1 || text.right > frame.right + 1)
          found.push(`${label}: clipped by ${box.tagName}.${box.className}`);
      }
    }
    return found;
  }, LINK_SCOPE_LABELS);
  expect(clipped).toEqual([]);

  // The link control still makes the permission call.
  await page
    .getByText('Only people with access', { exact: true })
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.stringify(
          (window as unknown as { __shareCalls: unknown[][] }).__shareCalls
        )
      )
    )
    .toContain('"linkShare":null');
});
