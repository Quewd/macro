import { describe, expect, it } from 'vitest';
import { onlyNetworkErrors } from './suggestions-source';

describe('onlyNetworkErrors', () => {
  it('a request cut off as the page left is not reported', () => {
    expect(onlyNetworkErrors([{ code: 'NETWORK_ERROR' }])).toBe(true);
  });

  it('a refusal from the server still is', () => {
    expect(onlyNetworkErrors([{ code: 'HTTP_ERROR' }])).toBe(false);
    expect(
      onlyNetworkErrors([{ code: 'NETWORK_ERROR' }, { code: 'UNAUTHORIZED' }])
    ).toBe(false);
    expect(onlyNetworkErrors([])).toBe(false);
  });
});
