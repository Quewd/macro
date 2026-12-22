import { afterEach, expect, it, vi } from 'vitest';
import { DCS_COMPLETIONS_READY, dcsCompletion } from './client';

afterEach(() => vi.unstubAllGlobals());

it('makes no completions call while the proxy is not set up (audit #13)', async () => {
  expect(DCS_COMPLETIONS_READY).toBe(false);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const result = await dcsCompletion({ model: 'gpt-4o-mini', messages: [] });
  expect(result.isErr()).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});
