/**
 * Branded type for QuewdId strings.
 * Format: `macro|email@domain.com`
 */
declare const QuewdIdBrand: unique symbol;
export type QuewdId = string & { readonly [QuewdIdBrand]: never };

/**
 * Type guard to check if a string is a valid QuewdId.
 */
export function isQuewdId(str: string): str is QuewdId {
  return str.startsWith('macro|') && str.slice(6).includes('@');
}

/**
 * Attempts to parse a string as a QuewdId.
 * Returns the QuewdId if valid, undefined otherwise.
 */
export function tryQuewdId(str: string): QuewdId | undefined {
  return isQuewdId(str) ? str : undefined;
}

/**
 * Extracts the email from a QuewdId.
 */
export function macroIdToEmail(id: QuewdId): string {
  return id.slice(6);
}

/**
 * Creates a QuewdId from an email address.
 * Returns undefined if the email is invalid.
 */
export function emailToMacroId(email: string): QuewdId | undefined {
  if (!email.includes('@')) {
    return undefined;
  }
  return `macro|${email}` as QuewdId;
}
