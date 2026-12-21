import { ROUTER_BASE } from '@app/constants/routerBase';
import type { SettingsTab } from '@core/constant/SettingsState';
import { settingsTabToSlug } from '@core/constant/settingsTabsConfig';
import { useLocation } from '@solidjs/router';
import { type Accessor, createEffect, onCleanup } from 'solid-js';

/**
 * The address a phone shows while the settings sheet is open: the page's own
 * settings link (`/app/settings/account`), or the settings list's.
 */
export function settingsSheetAddress(
  base: string,
  page: SettingsTab | undefined
): string {
  const root = `${base.replace(/\/$/, '')}/settings`;
  return page ? `${root}/${settingsTabToSlug(page)}` : root;
}

/** A route path with the router base, whether or not it already has it. */
function withBase(pathname: string): string {
  if (ROUTER_BASE === '/') return pathname;
  if (pathname === ROUTER_BASE || pathname.startsWith(`${ROUTER_BASE}/`)) {
    return pathname;
  }
  return `${ROUTER_BASE}${pathname}`;
}

/**
 * Keeps the browser address on the open sheet's page, so a phone can copy or
 * reload a settings link like a desktop. The sheet floats over the app
 * surface, whose route stays the router's; the address is only rewritten in
 * place (no history entry) and put back to that route when the sheet closes.
 */
export function useSettingsSheetAddress(
  open: Accessor<boolean>,
  page: Accessor<SettingsTab | undefined>
) {
  const location = useLocation();
  const routed = () =>
    `${withBase(location.pathname)}${location.search}${location.hash}`;
  let shown = false;
  const write = (address: string) => {
    if (window.location.pathname + window.location.search === address) return;
    window.history.replaceState(window.history.state, '', address);
  };
  createEffect(() => {
    // Read the route so a navigation under the open sheet (the deep link
    // landing on Home, say) is answered by writing the sheet's address again.
    const underneath = routed();
    if (open()) {
      shown = true;
      write(settingsSheetAddress(ROUTER_BASE, page()));
    } else if (shown) {
      shown = false;
      write(underneath);
    }
  });
  onCleanup(() => {
    if (shown) write(routed());
  });
}
