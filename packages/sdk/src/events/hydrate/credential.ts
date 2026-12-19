import { Team } from '../../entities/teams/team';
import type { QuewdClient } from '../../utils/client';
import type { QuewdEvent } from '../types';

export type CredentialChangedEvent = Extract<
  QuewdEvent,
  { event_type: 'passwords.credential.changed' }
>;

/**
 * Attach the team handle to an agent's credential-change hint. The vault
 * sends it only to the agent that may use the item, so only an agent's own
 * runtime ever receives it: it drops any cached value and fetches anew.
 */
export function hydrateCredentialChangedEvent(
  client: QuewdClient,
  { metadata }: CredentialChangedEvent,
) {
  return {
    event_type: 'passwords.credential.changed' as const,
    metadata,
    team: Team.byId(client, metadata.teamId),
  };
}
