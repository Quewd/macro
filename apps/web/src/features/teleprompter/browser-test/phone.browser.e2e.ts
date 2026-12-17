import { expect, test } from '@playwright/test';

const PROOF = process.env.TELEPROMPTER_PROOF_DIR;

test('fits a phone, with the script first', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('script-text').first()).toHaveValue(
    /Stop scrolling\./
  );
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBe(390);
  if (PROOF) {
    await page.screenshot({ path: `${PROOF}/shots/phone-390.png` });
  }
  await page.getByRole('button', { name: 'Show or hide the controls' }).click();
  await expect(page.getByTestId('script-row')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390
  );
  if (PROOF) {
    await page.screenshot({ path: `${PROOF}/shots/phone-390-settings.png` });
  }
});
