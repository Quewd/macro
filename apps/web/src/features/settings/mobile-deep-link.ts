import type { SettingsTab } from '@core/constant/SettingsState';
import { settingsSlugToTab } from '@core/constant/settingsTabsConfig';

/**
 * The sheet page a phone settings link opens: the linked section, Account for
 * a bare or unknown link, or the settings list (undefined) when phones don't
 * have that section, rather than a page that only says it is unavailable.
 */
export function mobileDeepLinkPage(
  slug: string | undefined,
  available: (tab: SettingsTab) => boolean
): SettingsTab | undefined {
  const tab = settingsSlugToTab(slug ?? '') ?? 'Account';
  return available(tab) ? tab : undefined;
}
