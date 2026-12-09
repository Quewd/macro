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

const ICLOUD: ConnectProviderRow = {
  id: 'ICLOUD',
  name: 'iCloud',
  detail: 'iCloud Mail. Not available yet',
  beta: false,
};

/**
 * The providers to offer, in order. Outlook is listed only when the server
 * offers it to this user; iCloud is always listed and never starts a sign-in.
 */
export function connectProviderRows(options: {
  outlookAvailable: boolean;
}): ConnectProviderRow[] {
  return options.outlookAvailable ? [GMAIL, OUTLOOK, ICLOUD] : [GMAIL, ICLOUD];
}

export const APPLE_ACCOUNT_URL = 'https://account.apple.com/';
