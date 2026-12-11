import { PERMISSION_IDS } from '@core/constant/permissions';
import { useHasPermission } from '@core/context/user';

/**
 * Whether the account is Quewd staff: the admin role the server grants
 * (`write:admin_panel`), never an email domain. The backend uses the same rule.
 */
export function isQuewdStaff(permissions: readonly string[]): boolean {
  return permissions.includes(PERMISSION_IDS.WRITE_ADMIN_PANEL);
}

/** Reactive staff check for the signed-in account, read from the server. */
export function useIsQuewdStaff() {
  return useHasPermission(PERMISSION_IDS.WRITE_ADMIN_PANEL);
}
