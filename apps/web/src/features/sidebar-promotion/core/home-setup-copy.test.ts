import { describe, expect, it } from 'vitest';
import { HOME_SETUP_PROMOTION } from './promotions';

// Site audit 12-18: Quewd uses no workspace or team wording. The Home card
// asked people to "invite teammates" with an "Invite team" button.
describe('the Home setup card', () => {
  it('says nothing of teams and has only its connect action', () => {
    const words = [
      HOME_SETUP_PROMOTION.headline,
      HOME_SETUP_PROMOTION.pitch,
      HOME_SETUP_PROMOTION.action,
    ].join(' ');
    expect(words).not.toMatch(/team|workspace/i);
    expect('secondaryAction' in HOME_SETUP_PROMOTION).toBe(false);
  });
});
