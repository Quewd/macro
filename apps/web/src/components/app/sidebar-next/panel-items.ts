import { t } from '@app/lib/i18n';
import { type Accessor, createMemo } from 'solid-js';
import { match } from 'ts-pattern';
import {
  isNavItemAvailable,
  type NavItemGates,
  SIDEBAR_NEXT_NAV_ITEMS,
  type SidebarNextNavItem,
  visibleNavItems,
} from './nav-items';
import { navSectionForRailId } from './nav-map';

/** Tasks wears the quewd wordmark; Messages' row is Chat. Home stays Home —
 * iQ is its own row (`IqRow`), added right after Home. */
export function panelRow(item: SidebarNextNavItem): SidebarNextNavItem {
  return match(item.id)
    .with('tasks', () => ({ ...item, wordmark: 'quewd' as const }))
    .with('channels', () => ({ ...item, label: t('nav.chat') }))
    .otherwise(() => item);
}

/**
 * The panel's destinations in order: the person's rail order, with each
 * section's bell (Messages: Notifications) right under it. The desktop side
 * panel and the phone's Home title both list these, so the two menus match.
 */
export function panelItems(gates: NavItemGates): SidebarNextNavItem[] {
  return visibleNavItems(gates).flatMap((item): SidebarNextNavItem[] => {
    const bellId = navSectionForRailId(item.id)?.bell;
    const bell = SIDEBAR_NEXT_NAV_ITEMS.find((entry) => entry.id === bellId);
    const row = panelRow(item);
    return bell && isNavItemAvailable(bell, gates) ? [row, bell] : [row];
  });
}

/** `panelItems`, memoized so an unread change doesn't remount the rows. */
export function createPanelItems(gates: Accessor<NavItemGates>) {
  return createMemo(() => panelItems(gates()));
}
