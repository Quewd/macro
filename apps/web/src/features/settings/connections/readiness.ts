import type { ComputerHelper } from '@app/features/terminal-sessions/core/bridge';
import type { Harness } from '@service-storage/client';
import type { IntegrationStatus } from './integrations-list';

/**
 * Integrations whose Connect needs an app registered under Quewd's own name
 * (an OAuth client id and secret, or a Pipedream project). Until one is, the
 * row says "Coming soon" instead of offering a Connect that fails.
 */
export const NEEDS_QUEWD_APP = {
  gmail: 'a Google OAuth client with the Gmail and Calendar scopes',
  outlook: 'a Microsoft Entra app with the Mail and Calendar scopes',
  github: 'a GitHub OAuth app and a GitHub App (pull request sync)',
  slack: 'a Pipedream Connect project (or a Slack app)',
  linear: 'a Pipedream Connect project (or a Linear OAuth app)',
  notion: 'a Pipedream Connect project (or a Notion integration)',
  granola: 'a Pipedream Connect project',
  catalog: 'a Pipedream Connect project (the app directory)',
} as const;

export type GatedIntegration = keyof typeof NEEDS_QUEWD_APP;

export const COMING_SOON = 'Coming soon';

/**
 * Which gated integrations are switched on, from a comma list of ids or
 * `all`. Unset means none: no Quewd app is registered yet.
 */
export function readyIntegrations(
  raw: string | undefined
): ReadonlySet<string> {
  const ids = (raw ?? '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (ids.includes('all')) return new Set(Object.keys(NEEDS_QUEWD_APP));
  return new Set(ids);
}

/** Whether `id` can connect here; ids that need no Quewd app always can. */
export function isIntegrationReady(
  id: string,
  raw: string | undefined = import.meta.env.VITE_QUEWD_INTEGRATIONS_READY
): boolean {
  if (!(id in NEEDS_QUEWD_APP)) return true;
  return readyIntegrations(raw).has(id);
}

/** What the "run coding agents in Quewd" row shows. */
export type LocalAgentsState = {
  status: IntegrationStatus;
  statusLabel?: string;
  /** Names of the paired computers, for the description. */
  paired: string[];
};

/**
 * Connected when one of the user's own paired computers is online, or the
 * session bridge on this Mac reports a paired helper. Paired but none online
 * reads Offline. Quewd's cloud computers and teammates' machines are not the
 * user's pairing and do not count.
 */
export function localAgentsState(
  harnesses: readonly Harness[] | undefined,
  bridgeHelpers: readonly ComputerHelper[] | undefined
): LocalAgentsState {
  const own = (harnesses ?? []).filter(
    (harness) =>
      harness.access === 'owner' &&
      !harness.computer_id &&
      !harness.team_agent_user_id
  );
  const helpers = bridgeHelpers ?? [];
  const paired = [...new Set(own.map((harness) => harness.name))];
  const online =
    own.some((harness) => harness.connected) || helpers.length > 0;
  if (online) return { status: 'connected', paired };
  if (own.length > 0)
    return { status: 'disconnected', statusLabel: 'Offline', paired };
  return { status: 'available', paired };
}
