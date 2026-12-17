import { expect, test } from '@playwright/test';
import { expectOneScreen } from './one-screen';

const PROOF = process.env.TELEPROMPTER_PROOF_DIR;

test('one phone screen holds the camera, the script and the controls', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('script-text').first()).toHaveValue(
    /Stop scrolling\./
  );
  await expect(page.getByTestId('camera-preview')).toBeVisible();
  await expectOneScreen(page);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBe(390);
  if (PROOF) await page.screenshot({ path: `${PROOF}/shots/phone-390.png` });
  await page.getByTestId('prompter-toggle').click();
  await expectOneScreen(page);
  if (PROOF)
    await page.screenshot({ path: `${PROOF}/shots/phone-390-reading.png` });
});
