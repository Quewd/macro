import { describe, expect, it } from 'vitest';
import { legacyAddressTarget } from './legacy-addresses';

describe('legacyAddressTarget', () => {
  it.each([
    ['/app/assets', '/documents'],
    ['/app/library/some/file', '/documents'],
    ['/app/messages', '/channels'],
    ['/app/clients', '/companies'],
    ['/app/requests', '/orders'],
    ['/app/creators', '/explore'],
    ['/app/studio', '/studio'],
    ['/app/Image', '/studio/image'],
    ['/app/video/old-id', '/studio/video'],
    ['/app/tools', '/studio'],
    ['/app/qapture', '/home'],
  ])('sends %s to %s', (from, to) => {
    expect(legacyAddressTarget(from, '/app')).toBe(to);
  });

  it('leaves real 404s and addresses outside the app alone', () => {
    expect(legacyAddressTarget('/app/no-such-page', '/app')).toBeUndefined();
    expect(legacyAddressTarget('/assets', '/app')).toBeUndefined();
    expect(legacyAddressTarget('/app/constructor', '/app')).toBeUndefined();
  });

  it('works under the desktop app base', () => {
    expect(legacyAddressTarget('/messages', '/')).toBe('/channels');
  });
});
