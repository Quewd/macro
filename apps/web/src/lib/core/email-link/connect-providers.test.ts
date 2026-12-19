import { describe, expect, it } from 'vitest';
import { connectProviderRows, rowAction } from './connect-providers';
import { icloudConnectErrorMessage } from './IcloudConnectDialog';

describe('iCloud in the provider chooser', () => {
  it('only explains iCloud while the server does not offer it', () => {
    expect(rowAction('ICLOUD', {})).toBe('explain');
    expect(rowAction('ICLOUD', { icloudAvailable: false })).toBe('explain');
    const row = connectProviderRows({
      gmailAvailable: true,
      outlookAvailable: false,
    }).at(-1);
    expect(row?.id).toBe('ICLOUD');
    expect(row?.detail).toContain('Not available yet');
  });

  it('connects iCloud once the server offers it', () => {
    expect(rowAction('ICLOUD', { icloudAvailable: true })).toBe('select');
    const rows = connectProviderRows({
      gmailAvailable: true,
      outlookAvailable: true,
      icloudAvailable: true,
    });
    expect(rows.map((row) => row.id)).toEqual(['GMAIL', 'OUTLOOK', 'ICLOUD']);
    expect(rows[2]?.detail).not.toContain('Not available');
  });

  it('never gates Gmail or Outlook on iCloud', () => {
    expect(rowAction('GMAIL', {})).toBe('select');
    expect(rowAction('OUTLOOK', {})).toBe('select');
  });
});

describe('Gmail in the provider chooser', () => {
  it('offers Gmail only to the people the server lets connect it', () => {
    const closed = connectProviderRows({
      gmailAvailable: false,
      outlookAvailable: true,
      icloudAvailable: true,
    });
    expect(closed.map((row) => row.id)).toEqual(['OUTLOOK', 'ICLOUD']);
    const invited = connectProviderRows({
      gmailAvailable: true,
      outlookAvailable: false,
    });
    expect(invited.map((row) => row.id)).toEqual(['GMAIL', 'ICLOUD']);
  });
});

describe('iCloud connect errors', () => {
  it('tells a refused login apart from an outage', () => {
    expect(icloudConnectErrorMessage('ICLOUD_REJECTED')).toContain(
      'didn’t accept'
    );
    expect(icloudConnectErrorMessage('ICLOUD_UNAVAILABLE')).toContain(
      'didn’t answer'
    );
    expect(icloudConnectErrorMessage(undefined)).toContain('Try again');
  });
});
