/** @vitest-environment jsdom */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bridgeClientFor } from './live';

vi.mock('@service-auth/fetch', () => ({
  getMacroApiToken: async () => 'quewd-token',
}));

const fetch = vi.fn(async () => Response.json({ sessions: [] }));

beforeEach(() => {
  fetch.mockClear();
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => vi.unstubAllGlobals());

it.each(['quewd.com', 'www.quewd.com', 'v2.quewd.com'])(
  'asks the visitor’s computer for nothing on the website %s',
  async (hostname) => {
    const client = bridgeClientFor({ hostname, desktopApp: false });
    expect(await client.list()).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  }
);

it.each([
  { hostname: 'app.example.com', desktopApp: true },
  { hostname: 'localhost', desktopApp: false },
])('asks the bridge from %o', async (page) => {
  expect(await bridgeClientFor(page).list()).toEqual([]);
  expect(fetch).toHaveBeenCalledOnce();
});
