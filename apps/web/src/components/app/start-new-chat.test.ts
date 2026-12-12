import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  homeSplits: new Set<string>(),
  homeNewChat: vi.fn(),
  openAgentComposer: vi.fn(),
  panelMounted: false,
}));

vi.mock('@app/features/home/primitives/home-new-chat', () => ({
  runHomeNewChat: (splitId: string | undefined) => {
    if (!splitId || !mocks.homeSplits.has(splitId)) return false;
    mocks.homeNewChat(splitId);
    return true;
  },
}));
vi.mock('@app/components/view-shell/navigation-panel', () => ({
  navigationPanel: {
    isMounted: () => mocks.panelMounted,
    clearPendingRow: vi.fn(),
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
    mocks.panelMounted = false;
    mocks.homeNewChat.mockClear();
    mocks.openAgentComposer.mockClear();
  });

  it('starts the new chat inside Home when Home, with a chat open, is active', () => {
    mocks.homeSplits.add('home-split');
    startNewChat(layout('home-split'));
    expect(mocks.homeNewChat).toHaveBeenCalledWith('home-split');
    expect(mocks.openAgentComposer).not.toHaveBeenCalled();
  });

  it('opens Home with nothing open from any other page beside the side panel', () => {
    mocks.panelMounted = true;
    const other = layout('inbox-split');
    startNewChat(other);
    expect(other.openWithSplit).toHaveBeenCalledWith(
      { type: 'component', id: 'home' },
      { mergeHistory: false }
    );
    expect(mocks.openAgentComposer).not.toHaveBeenCalled();
  });

  it('opens the new-chat composer from any other view without the side panel', () => {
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
