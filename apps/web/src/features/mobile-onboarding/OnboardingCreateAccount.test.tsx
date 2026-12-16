/** @vitest-environment jsdom */
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

const startSso = vi.hoisted(() => vi.fn());

vi.mock('@app/features/auth/useSsoLogin', () => ({
  useSsoLogin: () => startSso,
}));
vi.mock('@solidjs/router', () => ({ useNavigate: () => vi.fn() }));

import { OnboardingCreateAccount } from './OnboardingCreateAccount';

afterEach(cleanup);

it('creates the account with Google for identity only, and says so', () => {
  const view = render(() => <OnboardingCreateAccount />);

  fireEvent.click(view.getByRole('button', { name: /google/i }));

  expect(startSso).toHaveBeenCalledWith('google');
  expect(view.container.textContent).not.toMatch(
    /sync your email|connect gmail|contacts/i
  );
});
