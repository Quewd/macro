import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAutoRetryHome } from './auto-retry-home';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('refreshes a failed Home, and stops after a few tries', async () => {
  const refresh = vi.fn(async () => {});
  const [error, setError] = createSignal<unknown>(new Error('network'));
  const dispose = createRoot((d) => {
    useAutoRetryHome(error, refresh);
    return d;
  });
  await vi.advanceTimersByTimeAsync(1500);
  expect(refresh).toHaveBeenCalledTimes(1);
  setError(new Error('again'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refresh.mock.calls.length).toBeLessThanOrEqual(3);
  setError(undefined);
  await vi.advanceTimersByTimeAsync(60_000);
  const settled = refresh.mock.calls.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refresh).toHaveBeenCalledTimes(settled);
  dispose();
});
