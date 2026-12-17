import { beforeEach, describe, expect, it, vi } from 'vitest';
import { profileContent } from './navigation';
import { useOpenPerson } from './use-open-person';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  openDm: vi.fn(async () => {}),
  openWithSplit: vi.fn(),
}));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit: mocks.openWithSplit }),
}));
vi.mock('@core/util/open-direct-message', () => ({
  useOpenDirectMessage: () => mocks.openDm,
}));
vi.mock('@queries/quips/quips', () => ({ lookupQuipsProfile: mocks.lookup }));

const ID = 'macro|peter@example.com';
const OPTIONS = { activate: true, preferNewSplit: false };

beforeEach(() => vi.clearAllMocks());

describe('opening a person', () => {
  it('opens their profile by handle, never by account id', async () => {
    mocks.lookup.mockResolvedValue({ handle: 'peter' });
    await useOpenPerson()(ID);
    expect(mocks.openWithSplit).toHaveBeenCalledWith(
      profileContent('peter'),
      OPTIONS
    );
    expect(mocks.openDm).not.toHaveBeenCalled();
  });

  it('opens the conversation when there is no profile to show', async () => {
    mocks.lookup.mockRejectedValue(new Error('not found'));
    await useOpenPerson()(ID);
    expect(mocks.openDm).toHaveBeenCalledWith(ID, OPTIONS);
    expect(mocks.openWithSplit).not.toHaveBeenCalled();
  });
});
