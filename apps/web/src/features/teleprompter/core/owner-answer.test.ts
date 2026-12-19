import { describe, expect, it } from 'vitest';
import { ownerAnswer } from './script-list';

// Site audit 12-18: the server refused every account but the owner with a
// 404, which the browser logged as an error on every page load. It answers
// them `owner: false` now, and that answer must not open the teleprompter.
describe('the scripts answer', () => {
  const owned = { scripts: [], delivered: [], owner: true };
  it("is the owner's list", () => {
    expect(ownerAnswer(owned)).toBe(owned);
  });
  it('is nothing for any other account, so no way in shows', () => {
    expect(ownerAnswer({ scripts: [], delivered: [], owner: false })).toBe(
      undefined
    );
  });
  it('keeps working with a server that does not say owner yet', () => {
    const old = { scripts: [], delivered: [] };
    expect(ownerAnswer(old)).toBe(old);
    expect(ownerAnswer(undefined)).toBe(undefined);
  });
});
