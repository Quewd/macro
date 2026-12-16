import { render, screen, waitFor } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { err, ok } from 'neverthrow';
import { beforeEach, expect, it, vi } from 'vitest';
import { FooterActions } from './footer-actions';

const mocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }));
vi.mock('@service-auth/fetch', () => ({ fetchWithAuth: mocks.fetchWithAuth }));
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'user-1' }));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit: vi.fn() }),
}));
vi.mock('./app-update', () => ({
  useAppUpdate: () => () => ({ id: 'update-1' }),
}));
vi.mock('./update-button', () => ({
  UpdateButton: () => <button type="button">Update</button>,
}));
vi.mock('./profile-menu', () => ({
  ProfileMenuButton: () => <button type="button">Profile</button>,
}));

const mount = () =>
  render(() => (
    <QueryClientProvider client={new QueryClient()}>
      <FooterActions />
    </QueryClientProvider>
  ));
const buttons = () =>
  screen
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

beforeEach(() => {
  mocks.fetchWithAuth.mockReset();
});

it('ends with the teleprompter for its owner', async () => {
  mocks.fetchWithAuth.mockResolvedValue(ok({ scripts: [], delivered: [] }));
  mount();
  await screen.findByRole('button', { name: 'Teleprompter' });
  expect(buttons()).toEqual(['Profile', 'Update', 'Teleprompter']);
});

it('has no teleprompter for another account', async () => {
  mocks.fetchWithAuth.mockResolvedValue(
    err([{ code: 'NOT_FOUND', message: 'not found' }])
  );
  mount();
  await waitFor(() => expect(mocks.fetchWithAuth).toHaveBeenCalledTimes(1));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(buttons()).toEqual(['Profile', 'Update']);
});
