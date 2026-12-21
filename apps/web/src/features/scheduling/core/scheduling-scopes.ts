import type { SchedulingScope } from './types';

type TeamMember = { user_id: string; role?: string };

/**
 * The calendars a person can book on: always their own, plus their group's
 * once it has someone besides them. A group of one adds nothing their own
 * calendar does not, so the owner picker never offers it.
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
  if (data && others && others.length > 0) {
    const role = data.members.find(
      (member) => member.user_id === input.userId
    )?.role;
    result.push({
      id: data.team.id,
      name: data.team.name,
      teamId: data.team.id,
      canEdit: role !== undefined,
      canManageBookings: role === 'admin' || role === 'owner',
    });
  }
  return result;
}

/** The owner picker shows only when there is more than one calendar to pick. */
export const showsOwnerPicker = (scopes: readonly SchedulingScope[]) =>
  scopes.length > 1;
