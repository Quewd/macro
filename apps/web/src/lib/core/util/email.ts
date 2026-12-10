/** A loose check that a string looks like an email address (`a@b.c`). */
export function isValidEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export const INVALID_EMAIL_MESSAGE = 'Enter a valid email address.';
