import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  homeSplits: new Set<string>(),
  homeNewChat: vi.fn(),
  openAgentComposer: vi.fn(),
}));

vi.mock('@app/features/home/primitives/home-new-chat', () => ({
  runHomeNewChat: (splitId: string | undefined) => {
    if (!splitId || !mocks.homeSplits.has(splitId)) return false;
    mocks.homeNewChat(splitId);
    return true;
  },
}));
vi.mock('@app/features/agents-view/primitives/open-composer', () => ({
  openAgentComposer: mocks.openAgentComposer,
}));

const { startNewChat } = await import('./start-new-chat');

function layout(activeSplitId: string | undefined) {
  return { openWithSplit: vi.fn(), activeSplitId: () => activeSplitId };
}

describe('New chat (title bar and launcher)', () => {
  beforeEach(() => {
    mocks.homeSplits.clear();
    mocks.homeNewChat.mockClear();
    mocks.openAgentComposer.mockClear();
  });

  it('starts the new chat inside Home when Home, with a chat open, is active', () => {
    mocks.homeSplits.add('home-split');
    startNewChat(layout('home-split'));
    expect(mocks.homeNewChat).toHaveBeenCalledWith('home-split');
    expect(mocks.openAgentComposer).not.toHaveBeenCalled();
  });

  it('opens the new-chat composer from any other view', () => {
    const other = layout('inbox-split');
    startNewChat(other);
    expect(mocks.homeNewChat).not.toHaveBeenCalled();
    expect(mocks.openAgentComposer).toHaveBeenCalledWith(other, false);
  });

  it('opens it beside the current page when asked for a new split', () => {
    mocks.homeSplits.add('home-split');
    const home = layout('home-split');
    startNewChat(home, true);
    expect(mocks.homeNewChat).not.toHaveBeenCalled();
    expect(mocks.openAgentComposer).toHaveBeenCalledWith(home, true);
  });
});
