// @vitest-environment jsdom
import { createRoot, createSignal } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mayToggleTeamMemory,
  useActiveCallTeamShare,
} from '../use-toggle-share-with-team';

const mocks = vi.hoisted(() => ({
  context: undefined as unknown,
  mutate: vi.fn(),
  setShared: vi.fn(),
  userId: 'macro|creator@example.com',
  createdBy: 'macro|creator@example.com',
  teamMembers: [] as string[],
}));

vi.mock('../CallContext', () => ({ useCallContext: () => mocks.context }));
vi.mock('@queries/call/call', () => ({
  useToggleShareWithTeamMutation: () => ({
    mutateAsync: mocks.mutate,
    isPending: false,
  }),
  useCallRecordQuery: () => ({
    isSuccess: true,
    get data() {
      return { createdBy: mocks.createdBy };
    },
  }),
}));
vi.mock('@core/context/user', () => ({ useUserId: () => () => mocks.userId }));
vi.mock('@queries/team/teams', () => ({
  useCurrentTeamQuery: () => ({
    isSuccess: true,
    get data() {
      return { members: mocks.teamMembers.map((user_id) => ({ user_id })) };
    },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userId = 'macro|creator@example.com';
  mocks.createdBy = 'macro|creator@example.com';
  mocks.teamMembers = [];
  mocks.mutate.mockResolvedValue(true);
});

describe('active call team sharing', () => {
  it('refuses standalone calls and preserves channel call sharing', async () => {
    const [channelId, setChannelId] = createSignal<string | null>(null);
    mocks.context = {
      activeCallId: () => 'call-1',
      activeChannelId: channelId,
      setSharedWithTeam: mocks.setShared,
    };
    const control = createRoot(() => useActiveCallTeamShare());
    expect(control.canToggle()).toBe(false);
    await control.toggle();
    expect(mocks.mutate).not.toHaveBeenCalled();

    setChannelId('channel-1');
    expect(control.canToggle()).toBe(true);
    await control.toggle();
    expect(mocks.mutate).toHaveBeenCalledWith('call-1');
    expect(mocks.setShared).toHaveBeenCalledWith(true);

    setChannelId(null);
    await control.toggle();
    expect(mocks.mutate).toHaveBeenCalledOnce();
  });

  it("hides the switch from a channel member outside the creator's team", async () => {
    mocks.userId = 'macro|client@example.com';
    mocks.teamMembers = [
      'macro|creator@example.com',
      'macro|staff@example.com',
    ];
    mocks.context = {
      activeCallId: () => 'call-1',
      activeChannelId: () => 'channel-1',
      setSharedWithTeam: mocks.setShared,
    };
    const control = createRoot(() => useActiveCallTeamShare());
    expect(control.mayToggle()).toBe(false);
    expect(control.canToggle()).toBe(false);
    await control.toggle();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
});

describe('mayToggleTeamMemory', () => {
  const team = ['macro|creator@example.com', 'macro|staff@example.com'];
  it('admits the creator and their teammates only', () => {
    const createdBy = 'macro|Creator@example.com';
    expect(
      mayToggleTeamMemory({
        userId: 'macro|creator@example.com',
        createdBy,
        teamMemberIds: [],
      })
    ).toBe(true);
    expect(
      mayToggleTeamMemory({
        userId: 'macro|staff@example.com',
        createdBy,
        teamMemberIds: team,
      })
    ).toBe(true);
    expect(
      mayToggleTeamMemory({
        userId: 'macro|client@example.com',
        createdBy,
        teamMemberIds: team,
      })
    ).toBe(false);
    expect(
      mayToggleTeamMemory({
        userId: 'macro|staff@example.com',
        createdBy: undefined,
        teamMemberIds: team,
      })
    ).toBe(false);
    expect(
      mayToggleTeamMemory({
        userId: 'macro|staff@example.com',
        createdBy,
        teamMemberIds: ['macro|staff@example.com'],
      })
    ).toBe(false);
  });
});
