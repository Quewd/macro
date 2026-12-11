/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { pageUnloading } from './pageUnloading';

it('knows the page is leaving from pagehide until it is shown again', () => {
  expect(pageUnloading()).toBe(false);
  window.dispatchEvent(new Event('pagehide'));
  expect(pageUnloading()).toBe(true);
  window.dispatchEvent(new Event('pageshow'));
  expect(pageUnloading()).toBe(false);
});
