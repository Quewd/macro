import { describe, expect, it } from 'vitest';
import { oldestDate, systemFolderCreated } from './account-created';

describe('systemFolderCreated', () => {
  const account = '2026-01-01T00:00:00.000Z';

  it('prefers the oldest app folder', () => {
    expect(
      systemFolderCreated({
        folders: ['2026-05-02T00:00:00.000Z', '2026-03-01T00:00:00.000Z'],
        items: ['2026-02-01T00:00:00.000Z'],
        account,
      })
    ).toBe('2026-03-01T00:00:00.000Z');
  });

  it('falls back to the oldest owned item when there are no folders', () => {
    expect(
      systemFolderCreated({
        folders: [],
        items: [Date.parse('2026-04-01T00:00:00.000Z'), undefined],
        account,
      })
    ).toBe('2026-04-01T00:00:00.000Z');
  });

  it('falls back to the account creation date when nothing else exists', () => {
    expect(systemFolderCreated({ folders: [], items: [], account })).toBe(
      account
    );
  });

  it('is empty only when nothing is known', () => {
    expect(
      systemFolderCreated({
        folders: [undefined],
        items: [],
        account: undefined,
      })
    ).toBeUndefined();
  });

  it('ignores unreadable dates', () => {
    expect(oldestDate(['nope', '', null])).toBeUndefined();
  });
});
