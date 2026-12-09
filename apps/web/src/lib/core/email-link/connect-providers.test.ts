import { describe, expect, it } from 'vitest';
import { connectProviderRows } from './connect-providers';

describe('connectProviderRows', () => {
  it('lists Gmail, Outlook and iCloud when Outlook is offered', () => {
    expect(
      connectProviderRows({ outlookAvailable: true }).map((row) => row.id)
    ).toEqual(['GMAIL', 'OUTLOOK', 'ICLOUD']);
  });

  it('leaves Outlook out when the server does not offer it', () => {
    expect(
      connectProviderRows({ outlookAvailable: false }).map((row) => row.id)
    ).toEqual(['GMAIL', 'ICLOUD']);
  });

  it('starts a sign-in only for the providers the server supports', () => {
    const kinds = Object.fromEntries(
      connectProviderRows({ outlookAvailable: true }).map((row) => [
        row.id,
        row.kind,
      ])
    );
    expect(kinds).toEqual({
      GMAIL: 'oauth',
      OUTLOOK: 'oauth',
      ICLOUD: 'unavailable',
    });
  });

  it('gives every row a name no other row contains', () => {
    const names = connectProviderRows({ outlookAvailable: true }).map(
      (row) => row.name
    );
    for (const name of names)
      expect(names.filter((other) => other.includes(name))).toEqual([name]);
  });
});
