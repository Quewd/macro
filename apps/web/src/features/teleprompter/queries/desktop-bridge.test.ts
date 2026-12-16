import { QueryClient } from '@tanstack/solid-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { displaysQueryOptions } from './desktop-bridge';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));

const read = () =>
  new QueryClient().fetchQuery({
    queryKey: displaysQueryOptions().queryKey,
    queryFn: displaysQueryOptions().queryFn,
    retry: false,
  });

beforeEach(() => {
  mocks.invoke.mockReset();
});

it('takes an unknown command for an app that has no prompter window', async () => {
  for (const message of [
    'Command quewd_teleprompter_displays not found',
    'quewd_teleprompter_displays not allowed. Command not found',
  ]) {
    mocks.invoke.mockImplementation(async () => {
      throw message;
    });
    expect(await read()).toBeNull();
  }
});

it('takes any other failure for a failure, to be tried again', async () => {
  for (const message of ['timed out waiting', 'that display is not found']) {
    mocks.invoke.mockImplementation(async () => {
      throw message;
    });
    await expect(read()).rejects.toThrow();
  }
});

it('stops asking an app that has no prompter window', () => {
  const { refetchInterval } = displaysQueryOptions();
  expect(refetchInterval({ state: { data: null } })).toBe(false);
  expect(refetchInterval({ state: { data: undefined } })).toBe(3000);
  expect(refetchInterval({ state: { data: [] } })).toBe(3000);
});
