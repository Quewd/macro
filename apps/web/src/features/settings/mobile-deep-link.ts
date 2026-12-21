import type { SettingsTab } from '@core/constant/SettingsState';
import { settingsSlugToTab } from '@core/constant/settingsTabsConfig';
import { type Accessor, createEffect, untrack } from 'solid-js';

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

/**
 * Opens a phone settings link once, after the viewer's permissions have
 * loaded: which pages exist depends on them, so resolving earlier would send
 * an admin's link to a developer page to the list instead.
 */
export function openWhenPermissionsKnown(
  permissionsKnown: Accessor<boolean>,
  open: () => void
) {
  let opened = false;
  createEffect(() => {
    if (opened || !permissionsKnown()) return;
    opened = true;
    untrack(open);
  });
}
