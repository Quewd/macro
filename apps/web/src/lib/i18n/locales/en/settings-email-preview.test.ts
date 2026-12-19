import { describe, expect, it } from 'vitest';
import settingsEmail from './settings-email';

// Site audit 12-18: the row-style sample in Settings > Email showed made-up
// people (Avery Stone, Casey Moore). It reads as a neutral sample now.
describe('the email row-style sample', () => {
  it('names no one', () => {
    const sample = Object.entries(settingsEmail)
      .filter(([key]) => key.startsWith('preview'))
      .map(([, text]) => text);
    expect(sample).toEqual([
      'Sender',
      'Unread email',
      'Message preview',
      'Sender',
      'Read email',
      'Message preview',
    ]);
  });
});
