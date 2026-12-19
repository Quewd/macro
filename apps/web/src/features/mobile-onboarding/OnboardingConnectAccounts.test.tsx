/** @vitest-environment jsdom */
import { cleanup, render } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ enabled: [] as boolean[], gmail: true }));

vi.mock('@queries/auth', () => ({
  useGithubLinkStatusQuery: (options?: { enabled?: () => boolean }) => {
    seen.enabled.push(options?.enabled?.() ?? true);
    return { data: undefined };
  },
  useInitGithubLinkMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@queries/connectors/connectors', () => ({
  GITHUB_CONNECTOR_KEY: 'app/github',
  useConnectors: () => ({ ready: () => true, find: () => undefined }),
}));
vi.mock('@queries/auth/outlook-link', () => ({
  useGmailAvailable: () => () => seen.gmail,
}));
vi.mock('@queries/email/link', () => ({
  useEmailLinksQuery: () => ({ data: { links: [] } }),
}));
vi.mock('@core/email-link', () => ({ useAddInboxFlow: () => vi.fn() }));
vi.mock('@core/context/user', () => ({ useIsAuthenticated: () => () => true }));
vi.mock('@core/auth/authorize-github', () => ({ authorizeGithub: vi.fn() }));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { success: vi.fn(), failure: vi.fn() },
}));

import { OnboardingConnectAccounts } from './OnboardingConnectAccounts';

afterEach(() => {
  cleanup();
  seen.gmail = true;
});

// The link status answers 404 for anyone without GitHub: phone onboarding
// asked for it on every visit. Only a held GitHub connection has a link.
it('does not read the GitHub link of a user without GitHub', () => {
  render(() => <OnboardingConnectAccounts />);
  expect(seen.enabled.length).toBeGreaterThan(0);
  expect(seen.enabled.every((on) => on === false)).toBe(true);
});

it('shows Connect Gmail only to people who may connect a Google account', () => {
  const offered = render(() => <OnboardingConnectAccounts />);
  expect(offered.queryByRole('button', { name: /Connect Gmail/ })).toBeTruthy();
  offered.unmount();
  seen.gmail = false;
  const closed = render(() => <OnboardingConnectAccounts />);
  expect(closed.queryByRole('button', { name: /Connect Gmail/ })).toBeNull();
});
