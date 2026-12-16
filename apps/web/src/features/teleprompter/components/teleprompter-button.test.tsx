import { render, screen, waitFor } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { err, ok } from 'neverthrow';
import { beforeEach, expect, it, vi } from 'vitest';
import { TeleprompterButton } from './teleprompter-button';

const mocks = vi.hoisted(() => ({
  fetchWithAuth: vi.fn(),
  openWithSplit: vi.fn(),
}));
vi.mock('@service-auth/fetch', () => ({ fetchWithAuth: mocks.fetchWithAuth }));
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'user-1' }));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit: mocks.openWithSplit }),
}));

const mount = () =>
  render(() => (
    <QueryClientProvider client={new QueryClient()}>
      <TeleprompterButton />
    </QueryClientProvider>
  ));

beforeEach(() => {
  mocks.fetchWithAuth.mockReset();
  mocks.openWithSplit.mockReset();
});

it('opens the teleprompter for the account the server answers', async () => {
  mocks.fetchWithAuth.mockResolvedValue(ok({ scripts: [], delivered: [] }));
  mount();
  const button = await screen.findByRole('button', { name: 'Teleprompter' });
  button.click();
  expect(mocks.openWithSplit).toHaveBeenCalledWith({
    type: 'component',
    id: 'teleprompter',
  });
});

it('shows nothing to an account the server refuses, and asks only once', async () => {
  mocks.fetchWithAuth.mockResolvedValue(
    err([{ code: 'NOT_FOUND', message: 'not found' }])
  );
  const { container } = mount();
  await waitFor(() => expect(mocks.fetchWithAuth).toHaveBeenCalledTimes(1));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(container.querySelector('button')).toBeNull();
  expect(mocks.fetchWithAuth).toHaveBeenCalledTimes(1);
});
