import { ok } from 'neverthrow';

/** The session's sharing, held in the page so the panel can be driven with no service. */
export const OWNER = 'macro|owner@example.com';
let current: Record<string, unknown> = {
  id: 'session-permissions',
  owner: OWNER,
  linkShare: 'PUBLIC',
  linkShareAccessLevel: 'view',
  channelSharePermissions: [
    { channel_id: 'channel-design', access_level: 'edit' },
    { channel_id: 'channel-sales', access_level: 'view' },
  ],
};
export const calls: unknown[][] = [];
(window as unknown as { __shareCalls: unknown[][] }).__shareCalls = calls;

export async function fetchAgentSessionSharePermissions(_id: string) {
  return ok(current);
}

export async function updateAgentSessionSharePermissions(
  id: string,
  permissions: Record<string, unknown>
) {
  calls.push([id, permissions]);
  current = { ...current, ...permissions };
  return ok({});
}
