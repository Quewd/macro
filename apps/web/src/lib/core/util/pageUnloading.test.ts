/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { beginPageUnload, pageUnloading } from './pageUnloading';

it('knows the page is leaving from pagehide until it is shown again', () => {
  expect(pageUnloading()).toBe(false);
  window.dispatchEvent(new Event('pagehide'));
  expect(pageUnloading()).toBe(true);
  window.dispatchEvent(new Event('pageshow'));
  expect(pageUnloading()).toBe(false);
});

it('knows the page is leaving once it starts a navigation of its own', () => {
  expect(pageUnloading()).toBe(false);
  beginPageUnload();
  expect(pageUnloading()).toBe(true);
  window.dispatchEvent(new Event('pageshow'));
  expect(pageUnloading()).toBe(false);
});
