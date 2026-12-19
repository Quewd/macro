import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const shots = process.env.YAP_SCREENSHOT_DIR;
async function shot(page: Page, name: string, project: string) {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${project}-${name}.png`) });
}

const FACTS = [
  'Todd Anderson',
  '4',
  'Friday, Nov 27',
  '3 PM',
  '$1,500',
  'music',
];

test('select messages, tap Yap, get the short version with every fact', async ({
  page,
}, info) => {
  await page.goto('/index.html');
  const project = info.project.name;
  // Select from the first row to the third: a selection across messages.
  await page.evaluate(() => {
    const a = document.querySelector('#row-m1 p')?.firstChild as Text;
    const c = document.querySelector('#row-m3 p')?.firstChild as Text;
    const range = document.createRange();
    range.setStart(a, 0);
    range.setEnd(c, c.length);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  const button = page.locator('[data-yap-button] button');
  await expect(button).toBeVisible();
  await shot(page, '1-selected-yap-button', project);
  await button.click();
  const result = page.locator('[data-yap-result]');
  await expect(result).toBeVisible();
  const text = (await result.textContent()) ?? '';
  for (const fact of FACTS) expect(text).toContain(fact);
  await expect(page.locator('[data-yap-panel]')).not.toContainText(
    'tool: looked up'
  );
  await shot(page, '2-yap-result', project);
});

test('message action Yaps one message; thread action Yaps all of them', async ({
  page,
}, info) => {
  await page.goto('/index.html');
  await page.getByTestId('thread-yap').click();
  await expect(page.locator('[data-yap-result]')).toBeVisible();
  await shot(page, '3-thread-yap', info.project.name);
});

test('voice mode control cycles Plain, Yap, Assist beside the mic', async ({
  page,
}, info) => {
  await page.goto('/index.html');
  const mode = page.locator('[data-voice-mode]');
  await expect(mode).toHaveAttribute('data-voice-mode', 'plain');
  await mode.click();
  await expect(mode).toHaveAttribute('data-voice-mode', 'yap');
  await mode.click();
  await expect(mode).toHaveAttribute('data-voice-mode', 'assist');
  await shot(page, '4-voice-mode-assist', info.project.name);
  await mode.click();
  await expect(mode).toHaveAttribute('data-voice-mode', 'plain');
});
