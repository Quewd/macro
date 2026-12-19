import { macroIdToEmail, type QuewdId, tryQuewdId } from '@core/user/quewdId';
import { validate as validEmail } from 'email-validator';

const UTF8 = new TextEncoder();
export const MAX_CONTACT_ID_BYTES = 1024;

/** Admit supported Quewd identities, not every address accepted by email entry.
 * The Rust parser excludes '$' local parts; external addresses remain valid email recipients. */
export function canonicalContactUserId(value: string): QuewdId | undefined {
  if (value.length > MAX_CONTACT_ID_BYTES) return;
  const id = tryQuewdId(value.toLowerCase());
  return id &&
    !id.includes('$') &&
    UTF8.encode(id).length <= MAX_CONTACT_ID_BYTES &&
    validEmail(macroIdToEmail(id))
    ? id
    : undefined;
}
