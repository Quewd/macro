import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { ok } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordCard } from './password-card';

const mocks = vi.hoisted(() => ({ status: vi.fn() }));
vi.mock('@service-auth/client', () => ({
  authServiceClient: {
    getPasswordStatus: mocks.status,
    setPassword: vi.fn(),
  },
}));
vi.mock('@core/context/user', () => ({ useEmail: () => 'person@example.com' }));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { success: vi.fn(), failure: vi.fn(), alert: vi.fn() },
}));

beforeEach(() => {
  mocks.status.mockReset();
  window.scrollTo = vi.fn();
});
afterEach(cleanup);

describe('Settings > Account > Password', () => {
  it('offers to add a password to an account that signs in by code only', async () => {
    mocks.status.mockResolvedValue(ok({ has_password: false }));
    render(() => <PasswordCard />);

    await screen.findByRole('button', { name: 'Add password' });
    expect(screen.getByText(/Add a password for faster sign-in/)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Change password' })
    ).toBeNull();
  });

  it('offers to change the password of an account that has one', async () => {
    mocks.status.mockResolvedValue(ok({ has_password: true }));
    render(() => <PasswordCard />);

    await screen.findByRole('button', { name: 'Change password' });
    expect(
      screen.getByText(/You can still sign in with an emailed code/)
    ).toBeTruthy();
  });

  it('asks for the current password when changing one', async () => {
    mocks.status.mockResolvedValue(ok({ has_password: true }));
    render(() => <PasswordCard />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Change password' })
    );
    await screen.findByLabelText('Current password');
    expect(screen.getByLabelText('New password')).toBeTruthy();
  });

  it('does not ask for a current password when adding the first one', async () => {
    mocks.status.mockResolvedValue(ok({ has_password: false }));
    render(() => <PasswordCard />);
    // The button reads "Add password" while the status loads, but is disabled.
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Add password',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add password' }));
    await screen.findByLabelText('New password');
    expect(screen.queryByLabelText('Current password')).toBeNull();
  });
});
