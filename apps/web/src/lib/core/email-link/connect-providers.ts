/** A mail provider someone can pick when connecting an account. */
export type ConnectProviderId = 'GMAIL' | 'OUTLOOK' | 'ICLOUD';

export type ConnectProviderRow = {
  id: ConnectProviderId;
  /** The button's name. Kept to the provider's own name so it stays unique. */
  name: string;
  detail: string;
  beta: boolean;
};

const GMAIL: ConnectProviderRow = {
  id: 'GMAIL',
  name: 'Gmail',
  detail: 'Gmail or Google Workspace',
  beta: false,
};

const OUTLOOK: ConnectProviderRow = {
  id: 'OUTLOOK',
  name: 'Outlook / Microsoft 365',
  detail: 'Outlook.com or Microsoft 365',
  beta: true,
};

const ICLOUD_UNAVAILABLE: ConnectProviderRow = {
  id: 'ICLOUD',
  name: 'iCloud',
  detail: 'iCloud Mail. Not available yet',
  beta: false,
};

const ICLOUD: ConnectProviderRow = {
  id: 'ICLOUD',
  name: 'iCloud',
  detail: 'iCloud Mail, with an app-specific password',
  beta: false,
};

/**
 * The providers to offer, in order. Gmail and Outlook are listed only when
 * the server offers them to this user. iCloud is always listed; it connects
 * only when the server offers it, and otherwise explains what connecting
 * will need.
 */
export function connectProviderRows(options: {
  gmailAvailable: boolean;
  outlookAvailable: boolean;
  icloudAvailable?: boolean;
}): ConnectProviderRow[] {
  return [
    ...(options.gmailAvailable ? [GMAIL] : []),
    ...(options.outlookAvailable ? [OUTLOOK] : []),
    options.icloudAvailable ? ICLOUD : ICLOUD_UNAVAILABLE,
  ];
}

/** Shown when someone not invited to connect a Google account tries to. */
export const GMAIL_BY_INVITATION_MESSAGE =
  'Connecting a Google account is by invitation for now';

/**
 * What picking a row does: start that provider's connection, or explain why
 * iCloud cannot connect yet. iCloud starts only when the server offers it.
 */
export function rowAction(
  row: ConnectProviderId,
  options: { icloudAvailable?: boolean }
): 'select' | 'explain' {
  if (row !== 'ICLOUD') return 'select';
  return options.icloudAvailable ? 'select' : 'explain';
}

export const APPLE_ACCOUNT_URL = 'https://account.apple.com/';
