/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { render } from '@solidjs/testing-library';
import { expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getTeamInvites: vi.fn() }));
vi.mock('@service-auth/client', () => ({ authServiceClient: auth }));

import { useTeamInvitesQuery } from './invites';

// Only a team's admins and owner may list its invites; for a member the
// server answers 401 on every visit to Members.
it('does not ask for invites the viewer may not see', async () => {
  const client = new QueryClient();
  function Probe() {
    useTeamInvitesQuery(
      () => 'team-1',
      () => false
    );
    return null;
  }
  render(() => (
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>
  ));
  await Promise.resolve();
  expect(auth.getTeamInvites).not.toHaveBeenCalled();
});
