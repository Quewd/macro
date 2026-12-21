import { EXTERNAL_VIEW_PATH, LIST_VIEW_PATHS } from '@app/constants/list-views';
import { calendarPath } from '@app/features/calendar-view/calendar-url';
import { t } from '@app/lib/i18n';
import type { SidebarItem } from '@components/app/app-sidebar/sidebar';
import { TOKENS } from '@core/hotkey/tokens';
import BuildingsFillIcon from '@icon/system/fill/buildings-fill.svg';
import CalendarBlankFillIcon from '@icon/system/fill/calendar-blank-fill.svg';
import EnvelopeFillIcon from '@icon/system/fill/envelope-fill.svg';
import GitPullRequestFillIcon from '@icon/system/fill/git-pull-request-fill.svg';
import LightbulbFillIcon from '@icon/system/fill/lightbulb-fill.svg';
import LockFillIcon from '@icon/system/fill/lock-fill.svg';
import PhoneCallFillIcon from '@icon/system/fill/phone-call-fill.svg';
import PlugFillIcon from '@icon/system/fill/plug-fill.svg';
import AgentFillIcon from '@icon/system/fill/sparkle-fill.svg';
import BuildingsIcon from '@icon/system/regular/buildings.svg';
import CalendarCheckIcon from '@icon/system/regular/calendar-check.svg';
import GitPullRequestIcon from '@icon/system/regular/git-pull-request.svg';
import LightbulbIcon from '@icon/system/regular/lightbulb.svg';
import MagicWandIcon from '@icon/system/regular/magic-wand.svg';
import PlugIcon from '@icon/system/regular/plug.svg';
import PulseIcon from '@icon/system/regular/pulse.svg';
import QuotesIcon from '@icon/system/regular/quotes.svg';
import MagicWandFillIcon from '@phosphor-fill/magic-wand-fill.svg';
import PulseFillIcon from '@phosphor-fill/pulse-fill.svg';
import QuotesFillIcon from '@phosphor-fill/quotes-fill.svg';
import {
  AgentIcon,
  CalendarIcon as CalendarBlankIcon,
  EmailIcon as EnvelopeIcon,
  PrivateIcon as PasswordIcon,
  CallIcon as PhoneCallIcon,
} from '@ui/icons';
import type { NavIcon } from './nav-glyph';
import {
  QuewdAssetsIcon,
  QuewdAssetsOutlineIcon,
  QuewdExploreIcon,
  QuewdExploreOutlineIcon,
  QuewdHomeIcon,
  QuewdHomeOutlineIcon,
  QuewdMessagesIcon,
  QuewdMessagesOutlineIcon,
  QuewdNotificationsIcon,
  QuewdNotificationsOutlineIcon,
  QuewdSwirlIcon,
} from './quewd-icons';
import type { SidebarPrefs } from './use-sidebar-prefs';

/**
 * A SidebarRail nav button's definition: a `SidebarItem` plus the filled icon
 * the button switches to while its view is active. Both are required here,
 * unlike `SidebarItem['icon']` — a rail button is nothing but its glyph.
 */
export type SidebarNextNavItem = Omit<SidebarItem, 'hotkeyToken'> & {
  /** Only destinations with a registered GoTo shortcut expose a key hint. */
  hotkeyToken?: SidebarItem['hotkeyToken'];
  icon: NavIcon;
  /** Matching active variant of `icon`, shown while the view is active. */
  iconActive: NavIcon;
  /** Drawn in place of the label in the side panel. */
  wordmark?: 'iQ' | 'quewd';
};

/** More-menu destinations do not require an active icon or keyboard shortcut. */
export type SidebarNextMenuItem = Omit<
  SidebarNextNavItem,
  'iconActive' | 'hotkeyToken'
>;

/**
 * SidebarRail's nav buttons, in default render order.
 *
 * Original Quewd icons inherit `currentColor`, so the active button's `text-ink-muted` colours
 * the glyph.
 *
 * Every destination is an existing view id, so the `hotkeyToken`s are the ones
 * `GoToHotkeys` registers off `buildSidebarLinks` — `g h` reaches Home, `g f`
 * reaches Drive. These tokens only label the tooltips.
 */
export const SIDEBAR_NEXT_NAV_ITEMS = [
  {
    id: 'home',
    get label() {
      return t('nav.home');
    },
    href: LIST_VIEW_PATHS.home,
    icon: QuewdHomeOutlineIcon,
    iconActive: QuewdHomeIcon,
    hotkey: 'h',
    hotkeyToken: TOKENS.sidebar.goTo.home,
  },
  {
    id: 'tasks',
    get label() {
      return t('nav.tasks');
    },
    href: LIST_VIEW_PATHS.tasks,
    icon: QuewdSwirlIcon,
    iconActive: QuewdSwirlIcon,
    hotkey: 't',
    hotkeyToken: TOKENS.sidebar.goTo.tasks,
  },
  {
    id: 'explore',
    get label() {
      return t('nav.explore');
    },
    href: '/explore',
    icon: QuewdExploreOutlineIcon,
    iconActive: QuewdExploreIcon,
  },
  {
    id: 'quips',
    get label() {
      return t('nav.quips');
    },
    href: '/quips',
    icon: QuotesIcon,
    iconActive: QuotesFillIcon,
  },
  {
    id: 'for-you',
    get label() {
      return t('nav.forYou');
    },
    href: '/for-you',
    icon: LightbulbIcon,
    iconActive: LightbulbFillIcon,
  },
  {
    id: 'notifications',
    get label() {
      return t('nav.notifications');
    },
    href: '/notifications',
    icon: QuewdNotificationsOutlineIcon,
    iconActive: QuewdNotificationsIcon,
    hotkey: 'i',
    hotkeyToken: TOKENS.sidebar.goTo.notifications,
  },
  {
    id: 'documents',
    get label() {
      return t('nav.drive');
    },
    href: LIST_VIEW_PATHS.documents,
    icon: QuewdAssetsOutlineIcon,
    iconActive: QuewdAssetsIcon,
    hotkey: 'f',
    hotkeyToken: TOKENS.sidebar.goTo.documents,
  },
  {
    id: 'mail',
    get label() {
      return t('nav.email');
    },
    href: LIST_VIEW_PATHS.mail,
    icon: EnvelopeIcon,
    iconActive: EnvelopeFillIcon,
    hotkey: 'e',
    hotkeyToken: TOKENS.sidebar.goTo.mail,
  },
  {
    id: 'channels',
    get label() {
      return t('nav.chat');
    },
    href: LIST_VIEW_PATHS.channels,
    icon: QuewdMessagesOutlineIcon,
    iconActive: QuewdMessagesIcon,
    hotkey: 'c',
    hotkeyToken: TOKENS.sidebar.goTo.channels,
  },
  {
    id: 'calendar',
    get label() {
      return t('nav.calendar');
    },
    href: calendarPath('timeGridWeek'),
    icon: CalendarBlankIcon,
    iconActive: CalendarBlankFillIcon,
    hotkey: 'r',
    hotkeyToken: TOKENS.sidebar.goTo.calendar,
  },
  {
    id: 'passwords',
    get label() {
      return t('passwords.title');
    },
    href: '/passwords',
    icon: PasswordIcon,
    iconActive: LockFillIcon,
  },
  {
    id: 'agents',
    get label() {
      return t('nav.agents');
    },
    href: LIST_VIEW_PATHS.agents,
    icon: AgentIcon,
    iconActive: AgentFillIcon,
    hotkey: 'a',
    hotkeyToken: TOKENS.sidebar.goTo.agents,
  },
  {
    id: 'companies',
    get label() {
      return t('nav.customers');
    },
    href: LIST_VIEW_PATHS.companies,
    icon: BuildingsIcon,
    iconActive: BuildingsFillIcon,
    hotkey: 'o',
    hotkeyToken: TOKENS.sidebar.goTo.companies,
  },
  {
    id: 'calls',
    get label() {
      return t('nav.calls');
    },
    href: LIST_VIEW_PATHS.calls,
    icon: PhoneCallIcon,
    iconActive: PhoneCallFillIcon,
    hotkey: 'l',
    hotkeyToken: TOKENS.sidebar.goTo.calls,
  },
  {
    id: 'reviews',
    get label() {
      return t('nav.reviews');
    },
    href: '/reviews',
    icon: GitPullRequestIcon,
    iconActive: GitPullRequestFillIcon,
    hotkey: 'v',
    hotkeyToken: TOKENS.sidebar.goTo.reviews,
  },
  {
    id: 'activity',
    label: 'Activity',
    href: '/activity',
    icon: PulseIcon,
    iconActive: PulseFillIcon,
    hotkey: 'y',
    hotkeyToken: TOKENS.sidebar.goTo.activity,
  },
  {
    id: 'booking-links',
    get label() {
      return t('nav.scheduling');
    },
    href: '/scheduling',
    icon: CalendarCheckIcon,
    iconActive: CalendarCheckIcon,
  },
  {
    id: 'external',
    get label() {
      return t('nav.external');
    },
    href: EXTERNAL_VIEW_PATH,
    icon: PlugIcon,
    iconActive: PlugFillIcon,
    hotkey: 'x',
    hotkeyToken: TOKENS.sidebar.goTo.external,
  },
  {
    // In More: every AI tool and History.
    id: 'studio',
    get label() {
      return t('nav.studio');
    },
    href: '/studio',
    icon: MagicWandIcon,
    iconActive: MagicWandFillIcon,
  },
] satisfies SidebarNextNavItem[];

/** Availability gates for sidebar destinations. */
export type NavItemGates = {
  showNotifications: boolean;
  showForYou: boolean;
  showCustomers: boolean;
  showCalls: boolean;
  showReviews: boolean;
  showActivity: boolean;
  showExternal: boolean;
  showPasswords: boolean;
  /** User preferences for which items are shown and in what order. */
  prefs: SidebarPrefs;
};

/** Whether a feature-gated item is available for this account. */
export const isNavItemAvailable = (
  item: SidebarNextNavItem,
  gates: NavItemGates
): boolean => {
  if (item.id === 'notifications') return gates.showNotifications;
  if (item.id === 'for-you') return gates.showForYou;
  if (item.id === 'companies') return gates.showCustomers;
  if (item.id === 'calls') return gates.showCalls;
  if (item.id === 'reviews') return gates.showReviews;
  if (item.id === 'activity') return gates.showActivity;
  if (item.id === 'passwords') return gates.showPasswords;
  if (item.id === 'external') return gates.showExternal;
  return true;
};

/**
 * Passwords joined the rail after people saved custom orders. A saved order
 * without it places it right after Calendar, its default slot, instead of last;
 * every other id keeps the user's order.
 */
const withPasswords = (order: readonly string[]): readonly string[] => {
  if (order.includes('passwords')) return order;
  const calendar = order.indexOf('calendar');
  if (calendar === -1) return order;
  return [
    ...order.slice(0, calendar + 1),
    'passwords',
    ...order.slice(calendar + 1),
  ];
};

/**
 * Quew moved up under Home and Explore joined the rail after people saved
 * custom orders. A saved order without Explore predates both: it gets Quew
 * then Explore right after Home, and every other id keeps the user's order.
 * Once a saved order lists Explore, it is the user's own and is left alone.
 */
const withQuewAndExplore = (order: readonly string[]): readonly string[] => {
  if (order.includes('explore')) return order;
  const rest = order.filter((id) => id !== 'tasks');
  const home = rest.indexOf('home');
  if (home === -1) return order;
  return [
    ...rest.slice(0, home + 1),
    'tasks',
    'explore',
    ...rest.slice(home + 1),
  ];
};

/**
 * Quips joined the rail after people saved custom orders. A saved order
 * without it places it directly under Explore.
 */
const withQuips = (order: readonly string[]): readonly string[] => {
  if (order.includes('quips')) return order;
  const explore = order.indexOf('explore');
  if (explore === -1) return order;
  return [...order.slice(0, explore + 1), 'quips', ...order.slice(explore + 1)];
};

/** The Assets destination id — kept last in the nav, Google Drive style. */
export const ASSETS_NAV_ID = 'documents';

/**
 * Assets sits at the bottom of the main nav group, below every other
 * destination, whatever order the person saved. Nothing else moves.
 */
const moveAssetsLast = (items: SidebarNextNavItem[]): SidebarNextNavItem[] => {
  const index = items.findIndex((item) => item.id === ASSETS_NAV_ID);
  if (index === -1) return items;
  const assets = items[index];
  return [...items.slice(0, index), ...items.slice(index + 1), assets];
};

/**
 * Apply the user's custom order. Ids absent from `order` keep their relative
 * catalog position after ordered ones. Orders saved before Home could move
 * do not list it, and keep it first.
 */
export const orderNavItems = (
  items: SidebarNextNavItem[],
  order: readonly string[]
): SidebarNextNavItem[] => {
  if (order.length === 0) return items;

  const byId = new Map(items.map((item) => [item.id, item]));
  const used = new Set<string>();
  const result: SidebarNextNavItem[] = [];
  const push = (id: string) => {
    const item = byId.get(id);
    if (!item || used.has(id)) return;
    result.push(item);
    used.add(id);
  };

  const ids = order.includes('home') ? order : ['home', ...order];
  const migrated = withQuips(withQuewAndExplore(withPasswords(ids)));
  // For you follows Home, or Quew and Explore when those were just placed
  // under Home, until the person gives it a place of its own.
  const forYouAnchor = order.includes('explore') ? 'home' : 'quips';
  for (const id of migrated) {
    push(id);
    if (id === forYouAnchor && !order.includes('for-you')) push('for-you');
  }

  for (const item of items) {
    if (!used.has(item.id)) result.push(item);
  }

  return result;
};

/** Available items in customize-menu order — includes both shown and hidden. */
export const customizableNavItems = (
  gates: NavItemGates
): SidebarNextNavItem[] =>
  orderNavItems(
    SIDEBAR_NEXT_NAV_ITEMS.filter((item) => isNavItemAvailable(item, gates)),
    gates.prefs.order
  );

/** Hidden rail items, available for quick open in the More menu. */
export const moreMenuItems = (gates: NavItemGates): SidebarNextMenuItem[] =>
  customizableNavItems(gates).filter((item) => gates.prefs.hidden.has(item.id));

/**
 * The nav buttons currently on the outer rail.
 *
 * Gates are passed in rather than read here: they are PostHog-backed, and
 * `isFeatureEnabled` does not track them, so a flag that resolves after mount
 * would never reach the rendered list. Callers subscribe with `useFeatureFlag`.
 */
export const visibleNavItems = (gates: NavItemGates): SidebarNextNavItem[] =>
  moveAssetsLast(
    customizableNavItems(gates).filter(
      (item) => !gates.prefs.hidden.has(item.id)
    )
  );

export const HOME_NAV_ITEM: SidebarNextNavItem = SIDEBAR_NEXT_NAV_ITEMS[0];

/**
 * The default page, where the app opens: the first item on the rail, or Home
 * when every item is hidden.
 */
export const defaultNavItem = (gates: NavItemGates): SidebarNextNavItem =>
  visibleNavItems(gates)[0] ?? HOME_NAV_ITEM;
