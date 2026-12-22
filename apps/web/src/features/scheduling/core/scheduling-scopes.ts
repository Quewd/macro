import type { SchedulingScope } from './types';

type TeamMember = { user_id: string; role?: string };

/**
 * The calendars a person can book on: their own, plus their group's. A group
 * with no one else is marked `solo`: its links stay reachable (a link to it
 * still opens it), but the owner picker stays hidden.
 */
export function schedulingScopes(input: {
  userId: string | undefined;
  team?: {
    team: { id: string; name: string };
    members: readonly TeamMember[];
  };
}): SchedulingScope[] {
  const result: SchedulingScope[] = [
    {
      id: input.userId ?? 'me',
      name: 'Personal',
      canEdit: true,
      canManageBookings: true,
    },
  ];
  const data = input.team;
  const others = data?.members.filter(
    (member) => member.user_id !== input.userId
  );
  if (data) {
    const role = data.members.find(
      (member) => member.user_id === input.userId
    )?.role;
    result.push({
      id: data.team.id,
      name: data.team.name,
      teamId: data.team.id,
      canEdit: role !== undefined,
      canManageBookings: role === 'admin' || role === 'owner',
      solo: !others || others.length === 0,
    });
  }
  return result;
}

/**
 * The owner picker shows when a group has other people, or when a group of
 * one is the calendar on screen (so Personal stays one click away).
 */
export const showsOwnerPicker = (
  scopes: readonly SchedulingScope[],
  selectedId?: string
) =>
  scopes.some(
    (scope) => scope.teamId && (!scope.solo || scope.id === selectedId)
  );
