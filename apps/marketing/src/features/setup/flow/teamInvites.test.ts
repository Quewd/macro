import { describe, expect, it } from 'vitest';
import {
  PREFILL_CAP,
  prefillableTeammates,
  removeInviteSlot,
  validInviteEmails,
} from './teamInvites';

const contact = (email: string) => ({ email });

describe('prefillableTeammates', () => {
  it('picks same-domain contacts, skipping the user and duplicates', () => {
    expect(
      prefillableTeammates({
        contacts: [
          contact('ada@quewd.com'),
          contact('grace@other.com'),
          contact('ada@quewd.com'),
          contact('me@quewd.com'),
          contact('alan@quewd.com'),
        ],
        domain: 'quewd.com',
        ownEmail: 'me@quewd.com',
      })
    ).toEqual(['ada@quewd.com', 'alan@quewd.com']);
  });

  it('pre-adds nothing without a suggested domain', () => {
    expect(
      prefillableTeammates({
        contacts: [contact('ada@gmail.com')],
        domain: undefined,
        ownEmail: 'me@gmail.com',
      })
    ).toEqual([]);
  });

  it('caps how many teammates get pre-added', () => {
    const contacts = Array.from({ length: PREFILL_CAP + 3 }, (_, i) =>
      contact(`teammate${i}@quewd.com`)
    );
    expect(
      prefillableTeammates({
        contacts,
        domain: 'quewd.com',
        ownEmail: 'me@quewd.com',
      })
    ).toHaveLength(PREFILL_CAP);
  });
});

describe('removeInviteSlot', () => {
  it('drops the row at the index, keeping one empty row when the last goes', () => {
    expect(removeInviteSlot(['a@quewd.com', 'b@quewd.com', ''], 1)).toEqual([
      'a@quewd.com',
      '',
    ]);
    expect(removeInviteSlot(['a@quewd.com'], 0)).toEqual(['']);
  });
});

describe('validInviteEmails', () => {
  it('normalizes case before deduplication and self exclusion', () => {
    expect(
      validInviteEmails(
        ['ADA@Quewd.com', 'ada@quewd.com', 'ME@QUEWD.COM'],
        'me@quewd.com'
      )
    ).toEqual(['ada@quewd.com']);
  });
  it('trims, dedupes, and drops blanks, junk, and the user themselves', () => {
    expect(
      validInviteEmails(
        [' ada@quewd.com ', 'ada@quewd.com', '', 'nope', 'me@quewd.com'],
        'me@quewd.com'
      )
    ).toEqual(['ada@quewd.com']);
  });
});
