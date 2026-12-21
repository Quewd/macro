import { describe, expect, it } from 'vitest';
import { schedulingScopes, showsOwnerPicker } from './scheduling-scopes';

const team = (members: { user_id: string; role?: string }[]) => ({
  team: { id: 't1', name: 'Example' },
  members,
});

describe('schedulingScopes', () => {
  it('offers only Personal when the person has no group', () => {
    const scopes = schedulingScopes({ userId: 'u1' });
    expect(scopes.map((scope) => scope.name)).toEqual(['Personal']);
    expect(showsOwnerPicker(scopes)).toBe(false);
  });

  it('keeps a group of one, so its links stay reachable, but hides the picker', () => {
    const scopes = schedulingScopes({
      userId: 'u1',
      team: team([{ user_id: 'u1', role: 'owner' }]),
    });
    expect(scopes.map((scope) => scope.name)).toEqual(['Personal', 'Example']);
    expect(scopes[1]).toMatchObject({ teamId: 't1', canManageBookings: true });
    expect(showsOwnerPicker(scopes)).toBe(false);
  });

  it('shows the picker when a group of one is already open, so Personal is one click away', () => {
    const scopes = schedulingScopes({
      userId: 'u1',
      team: team([{ user_id: 'u1', role: 'owner' }]),
    });
    expect(showsOwnerPicker(scopes, 't1')).toBe(true);
  });

  it('adds a group with other people, with the person’s rights', () => {
    const scopes = schedulingScopes({
      userId: 'u1',
      team: team([
        { user_id: 'u1', role: 'member' },
        { user_id: 'u2', role: 'owner' },
      ]),
    });
    expect(scopes).toHaveLength(2);
    expect(scopes[1]).toMatchObject({
      teamId: 't1',
      canEdit: true,
      canManageBookings: false,
    });
    expect(showsOwnerPicker(scopes)).toBe(true);
  });
});
