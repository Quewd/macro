import { describe, expect, it } from 'vitest';
import { failureKey } from './errors';

describe('failureKey', () => {
  it('asks for a pause when the limit was hit', () => {
    expect(
      failureKey(new Error('HTTP error! status: 429'), 'quips.postFailed')
    ).toBe('quips.tooMany');
  });
  it('keeps the plain words for anything else', () => {
    expect(
      failureKey(new Error('HTTP error! status: 500'), 'quips.postFailed')
    ).toBe('quips.postFailed');
    expect(failureKey(undefined, 'quips.actionFailed')).toBe(
      'quips.actionFailed'
    );
  });
});
