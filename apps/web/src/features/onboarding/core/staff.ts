import { emailDomain } from './team';

const QUEWD_STAFF_DOMAIN = 'quewd.com';

/** Whether the address belongs to a Quewd staff account (`@quewd.com`). */
export function isQuewdStaffEmail(address: string | undefined): boolean {
  return emailDomain(address) === QUEWD_STAFF_DOMAIN;
}

/** Whether this account gets the staff Bypass button on the onboarding flow. */
export function canBypassOnboarding(address: string | undefined): boolean {
  return isQuewdStaffEmail(address?.trim());
}
