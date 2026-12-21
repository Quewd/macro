import { useEmail } from '@core/context/user';
import { isRealNamePart, useOwnUserName } from '@queries/auth/user-name-self';
import type { Accessor } from 'solid-js';

/**
 * Names a team gets from a sample address rather than a real company: the
 * onboarding default for `example.com` is "Example". Never shown as-is.
 */
const PLACEHOLDER_TEAM_NAMES = new Set(['', 'example', 'example team']);

/** Whether a stored team name is a placeholder, not a name anyone chose. */
export function isPlaceholderTeamName(name: string | null | undefined) {
  return PLACEHOLDER_TEAM_NAMES.has((name ?? '').trim().toLowerCase());
}

/**
 * The name to show for the people you share with: the team's own name, or
 * the viewer's own name when the stored one is a placeholder.
 */
export function teamDisplayName(
  teamName: string | null | undefined,
  ownName: string
): string {
  return isPlaceholderTeamName(teamName) ? ownName : (teamName ?? '').trim();
}

/** The viewer's own name: first and last, else the email's local part. */
export function ownDisplayName(
  name: { first_name?: string | null; last_name?: string | null } | undefined,
  email: string | undefined
): string {
  return (
    [name?.first_name, name?.last_name]
      .filter(isRealNamePart)
      .map((part) => part?.trim())
      .join(' ') ||
    email?.split('@')[0] ||
    ''
  );
}

/** {@link ownDisplayName} for the signed-in viewer. */
export function useOwnDisplayName(): Accessor<string> {
  const email = useEmail();
  const name = useOwnUserName();
  return () => ownDisplayName(name(), email());
}
