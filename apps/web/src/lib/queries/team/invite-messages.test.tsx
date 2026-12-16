/** @vitest-environment jsdom */

import { render } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { errAsync, okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createTeam: vi.fn(),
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
import { useCreateTeamWithInvitesMutation } from './teams';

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

describe('an invitation whose email failed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.inviteToTeam.mockReturnValue(
      errAsync([{ code: 'SERVER_ERROR', message: 'not sent' }])
    );
  });

  it('does not read as sent', async () => {
    const invite = inComponent(() => useInviteToTeamMutation());
    await expect(
      invite.mutateAsync({
        teamId: 'team-1',
        request: { invites: [{ email: 'new@example.com' }] },
      })
    ).rejects.toBeDefined();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.failure).toHaveBeenCalledWith('Couldn’t send invitation');
  });

  it('keeps the team that was just created', async () => {
    const team = { id: 'team-1', name: 'Example', owner_id: 'owner' };
    mocks.createTeam.mockReturnValue(okAsync(team));
    const create = inComponent(() => useCreateTeamWithInvitesMutation());
    await expect(
      create.mutateAsync({
        name: 'Example',
        invites: [{ email: 'new@example.com' }],
      })
    ).resolves.toEqual(team);
    expect(mocks.failure).toHaveBeenCalledTimes(1);
    expect(mocks.failure.mock.calls[0]?.[0]).toBe(
      'Couldn’t send every invitation'
    );
    expect(mocks.success).toHaveBeenCalledWith('Team created');
  });
});
