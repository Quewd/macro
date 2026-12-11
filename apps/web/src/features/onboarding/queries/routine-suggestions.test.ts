import { NO_SUGGESTIONS } from '@app/features/routine-suggestions/core/read-suggestions';
import { errAsync } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchWithToken: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock('@core/util/fetchWithToken', () => ({
  fetchWithToken: mocks.fetchWithToken,
}));
vi.mock('@queries/client', () => ({
  queryClient: { setQueryData: mocks.setQueryData },
}));

const { seedRoutineSuggestions } = await import('./routine-suggestions');

describe('seedRoutineSuggestions (onboarding Routines step)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('seeds the empty state, not an error, when the server answers 404', async () => {
    mocks.fetchWithToken.mockReturnValue(
      errAsync([{ code: 'NOT_FOUND', message: 'We couldn’t find that' }])
    );
    await expect(seedRoutineSuggestions()).resolves.toEqual(NO_SUGGESTIONS);
    expect(mocks.setQueryData).toHaveBeenCalledWith(
      expect.anything(),
      NO_SUGGESTIONS
    );
  });

  it('still fails on a real server error', async () => {
    mocks.fetchWithToken.mockReturnValue(
      errAsync([{ code: 'SERVER_ERROR', message: 'Something went wrong' }])
    );
    await expect(seedRoutineSuggestions()).rejects.toBeDefined();
    expect(mocks.setQueryData).not.toHaveBeenCalled();
  });
});
