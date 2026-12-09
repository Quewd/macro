/** A mail provider someone can pick when connecting an account. */
export type ConnectProviderId = 'GMAIL' | 'OUTLOOK' | 'ICLOUD';

export type ConnectProviderRow = {
  id: ConnectProviderId;
  /** The button's name. Kept to the provider's own name so it stays unique. */
  name: string;
  detail: string;
  beta: boolean;
  /**
   * `oauth` hands off to the provider's sign-in. `unavailable` has no server
   * support yet, so picking it explains what it will need and starts nothing.
   */
  kind: 'oauth' | 'unavailable';
};

const GMAIL: ConnectProviderRow = {
  id: 'GMAIL',
  name: 'Gmail',
  detail: 'Gmail or Google Workspace',
  beta: false,
  kind: 'oauth',
};

const OUTLOOK: ConnectProviderRow = {
  id: 'OUTLOOK',
  name: 'Outlook / Microsoft 365',
  detail: 'Outlook.com or an individual Microsoft 365 account',
  beta: true,
  kind: 'oauth',
};

const ICLOUD: ConnectProviderRow = {
  id: 'ICLOUD',
  name: 'iCloud',
  detail: 'iCloud Mail. Not available yet',
  beta: false,
  kind: 'unavailable',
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

/** What connecting iCloud Mail will ask for once the server supports it. */
export const ICLOUD_REQUIREMENTS = [
  'Your iCloud Mail address',
  'An app-specific password from Apple, never your Apple Account password',
] as const;

export const APPLE_ACCOUNT_URL = 'https://account.apple.com/';
