import { describe, expect, it } from 'vitest';
import { goesToWelcome } from './public-landing';

describe('the signed-out web root', () => {
  it('sends invite and referral links to welcome', () => {
    for (const query of [
      '?referral_code=x',
      '?referral=x',
      '?token=x',
      '?invite=x&utm_source=y',
    ])
      expect(goesToWelcome(query)).toBe(true);
  });

  it('keeps ad and tracking visitors on Explore', () => {
    for (const query of ['', '?utm_source=x', '?fbclid=x', '?gclid=x'])
      expect(goesToWelcome(query)).toBe(false);
  });
});
