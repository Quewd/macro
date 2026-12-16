/** @vitest-environment jsdom */

import { render } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  inviteToTeam: vi.fn(),
  sendReferralInvite: vi.fn(),
  success: vi.fn(),
  failure: vi.fn(),
}));
vi.mock('@service-auth/client', () => ({ authServiceClient: mocks }));
vi.mock('@service-contacts/client', () => ({
  contactsClient: { addContact: () => okAsync(undefined) },
}));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { success: mocks.success, failure: mocks.failure },
}));

import {
  useInviteToTeamMutation,
  useResendTeamInviteMutation,
} from './invites';
import { useSendReferralInvitesMutation } from './referrals';

/** Runs `use` in a component, as the app does. */
function inComponent<T>(use: () => T): T {
  let value!: T;
  function Probe() {
    value = use();
    return null;
  }
  render(() => (
    <QueryClientProvider client={new QueryClient()}>
      <Probe />
    </QueryClientProvider>
  ));
  return value;
}

// The server answers once an invite is saved and its email queued. Whether the
// email left is not known here, so no message may say that it did.
describe('what an accepted invite says', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.inviteToTeam.mockReturnValue(okAsync(undefined));
    mocks.sendReferralInvite.mockReturnValue(okAsync(undefined));
  });

  it('a team invite', async () => {
    const invite = inComponent(() => useInviteToTeamMutation());
    await invite.mutateAsync({
      teamId: 'team-1',
      request: { invites: [{ email: 'new@example.com' }] },
    });
    expect(mocks.success).toHaveBeenCalledWith('Sending invitation');
  });

  it('a resent team invite', async () => {
    const resend = inComponent(() => useResendTeamInviteMutation());
    await resend.mutateAsync({ teamId: 'team-1', email: 'new@example.com' });
    expect(mocks.success).toHaveBeenCalledWith('Sending invitation again');
  });

  it('referral invites', async () => {
    const refer = inComponent(() => useSendReferralInvitesMutation());
    await refer.mutateAsync(['one@example.com']);
    expect(mocks.success).toHaveBeenCalledWith('Sending invite');
    await refer.mutateAsync(['one@example.com', 'two@example.com']);
    expect(mocks.success).toHaveBeenLastCalledWith('Sending 2 invites');
  });
});
