import { describe, expect, it } from 'vitest';
import { showsEmailOptInBanner } from './email-privacy';

describe('showsEmailOptInBanner', () => {
  it('stays hidden while no email is connected', () => {
    expect(
      showsEmailOptInBanner({ loaded: true, enabled: false, hasMailbox: false })
    ).toBe(false);
  });

  it('asks once a connected mailbox is not contributing', () => {
    expect(
      showsEmailOptInBanner({ loaded: true, enabled: false, hasMailbox: true })
    ).toBe(true);
  });

  it('stays hidden once email contributes, or before settings load', () => {
    expect(
      showsEmailOptInBanner({ loaded: true, enabled: true, hasMailbox: true })
    ).toBe(false);
    expect(
      showsEmailOptInBanner({
        loaded: false,
        enabled: undefined,
        hasMailbox: true,
      })
    ).toBe(false);
  });
});
