import { describe, expect, it } from 'vitest';
import {
  isPlaceholderTeamName,
  ownDisplayName,
  teamDisplayName,
} from './team-display-name';

describe('team display name', () => {
  it('never shows the placeholder "Example"', () => {
    expect(isPlaceholderTeamName('Example')).toBe(true);
    expect(isPlaceholderTeamName(' example ')).toBe(true);
    expect(teamDisplayName('Example', 'Ada Lovelace')).toBe('Ada Lovelace');
    expect(teamDisplayName('', 'ada')).toBe('ada');
  });

  it('keeps a name someone chose', () => {
    expect(isPlaceholderTeamName('Acme')).toBe(false);
    expect(teamDisplayName('Acme', 'Ada Lovelace')).toBe('Acme');
  });

  it('reads the viewer by name, else by the email local part', () => {
    expect(
      ownDisplayName({ first_name: 'Ada', last_name: 'N/A' }, 'ada@example.com')
    ).toBe('Ada');
    expect(ownDisplayName(undefined, 'someone@example.com')).toBe('someone');
  });
});
