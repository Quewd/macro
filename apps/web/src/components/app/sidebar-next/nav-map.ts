import { t } from '@app/lib/i18n';

/**
 * The app's navigation in one place. The desktop side panel, the phone's
 * bottom bar, a page's details panel and Back all read this map, so moving a button here
 * moves it everywhere.
 *
 * Every Quewd destination stays: a page that is not a section's own button
 * belongs to a section (its button lights while the page is open) and is
 * reached from inside that section, the More menu, or Search (⌘K).
 */

/** The sections, in the order their buttons appear. */
export type NavSectionId =
  | 'home'
  | 'quew'
  | 'explore'
  | 'quips'
  | 'messages'
  | 'assets'
  | 'profile';

export type NavSection = {
  id: NavSectionId;
  /** The rail button that opens it: a `SIDEBAR_NEXT_NAV_ITEMS` id, or `settings` for the footer button. */
  railId: string;
  readonly label: string;
  /** Top of the rail, or its footer (Profile). */
  placement: 'top' | 'bottom';
  /** Pages (split content ids) that belong here; the first is where the button goes. */
  pages: readonly string[];
  /** A bell beside the section's button opens this page (Messages: Notifications). */
  bell?: string;
};

/** Which side panel a page opens, and how. */
export type NavPanel =
  /** No side panel. */
  | 'none'
  /** The details panel, from the header's panel toggle; an outside click closes it. */
  | 'details'
  /** The details panel, from the page's own panel icon; only that icon (or Escape inside it) closes it. */
  | 'details-sticky';

/** A page a section owns, or an item opened inside one. */
export type NavPage = {
  section: NavSectionId;
  panel: NavPanel;
  /** Where Back goes when there is nothing behind the page: a page id, or none. */
  back?: string;
};

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: 'home',
    railId: 'home',
    get label() {
      return t('nav.home');
    },
    placement: 'top',
    // The Quew agent and its sessions live on Home. Search (⌘K) belongs to
    // no section, so no rail button lights while it is open.
    pages: [
      'home',
      'agents',
      'for-you',
      'recent',
      'calendar',
      'activity',
      'booking-links',
    ],
  },
  {
    id: 'quew',
    railId: 'tasks',
    get label() {
      return t('nav.tasks');
    },
    placement: 'top',
    // My week, Team and the project views are filters on Quew.
    pages: ['tasks', 'tasks-projects', 'projects', 'reviews'],
  },
  {
    id: 'explore',
    railId: 'explore',
    get label() {
      return t('nav.explore');
    },
    placement: 'top',
    // Studio's tools sit with Explore, where people find things to make.
    pages: ['explore', 'studio', 'studio-tool'],
  },
  {
    id: 'quips',
    railId: 'quips',
    get label() {
      return t('nav.quips');
    },
    placement: 'top',
    pages: ['quips'],
  },
  {
    id: 'messages',
    railId: 'channels',
    get label() {
      return t('nav.chat');
    },
    placement: 'top',
    pages: ['channels', 'notifications', 'mail', 'calls', 'external'],
    bell: 'notifications',
  },
  {
    id: 'assets',
    railId: 'documents',
    get label() {
      return t('nav.drive');
    },
    placement: 'top',
    // Clients (Quewd's companies) and passwords are kept with the drive.
    pages: ['documents', 'folders', 'companies', 'passwords', 'clients'],
  },
  {
    id: 'profile',
    railId: 'settings',
    get label() {
      return t('nav.profile');
    },
    placement: 'bottom',
    pages: ['settings'],
  },
];

/** Items opened inside a section: their panel, and where Back goes. */
export const NAV_ITEM_PAGES: Readonly<Record<string, NavPage>> = {
  task: { section: 'quew', panel: 'details-sticky', back: 'tasks' },
  // Task projects are initiatives; `project` is Quewd's legacy Drive folder.
  initiative: { section: 'quew', panel: 'details', back: 'tasks' },
  project: { section: 'assets', panel: 'details', back: 'documents' },
  md: { section: 'assets', panel: 'details', back: 'documents' },
  document: { section: 'assets', panel: 'details', back: 'documents' },
  channel: { section: 'messages', panel: 'none', back: 'channels' },
  email: { section: 'messages', panel: 'details', back: 'mail' },
  chat: { section: 'home', panel: 'none', back: 'home' },
  company: { section: 'assets', panel: 'details', back: 'companies' },
  client: { section: 'assets', panel: 'details', back: 'clients' },
  'quips-person': { section: 'quips', panel: 'none', back: 'quips' },
  'quips-post': { section: 'quips', panel: 'none', back: 'quips' },
};

const SECTION_BY_PAGE = new Map<string, NavSectionId>(
  NAV_SECTIONS.flatMap((section) =>
    section.pages.map((page) => [page, section.id] as const)
  )
);

/** The section a page or an opened item belongs to, if the map lists it. */
export function navSectionOf(pageId: string): NavSectionId | undefined {
  return SECTION_BY_PAGE.get(pageId) ?? NAV_ITEM_PAGES[pageId]?.section;
}

/**
 * Views of a section's own page that keep its side-panel row lit: Quew's
 * project views are filters on Quew, a folder is inside Assets.
 */
const SECTION_VIEWS: Partial<Record<NavSectionId, readonly string[]>> = {
  quew: ['tasks-projects', 'projects'],
  assets: ['folders'],
};

/**
 * Whether a side-panel row is lit for the open page. A row lights for its own
 * page, a view of it, and an item opened inside it (a task in quewd., a
 * channel in Chat, a file in Assets). A page with no row of its own
 * (Calendar, Scheduling, Customers, Pull requests, Orders...) lights none,
 * even though the phone's dock files it under a section (Eric, 2026-12-21:
 * one icon means one thing).
 */
export function lightsSidebarRow(railId: string, pageId: string): boolean {
  // An opened item lights the row of the list it came from (an email lights
  // Mail, a company Companies) and only that one; hidden rows light nothing.
  const item = NAV_ITEM_PAGES[pageId];
  if (item) return item.back === railId;
  const section = navSectionForRailId(railId);
  if (!section) return false;
  if (section.pages[0] === pageId) return true;
  return SECTION_VIEWS[section.id]?.includes(pageId) ?? false;
}

/** Whether a page is a section's bell, a button of its own under the section. */
export function isNavBell(pageId: string): boolean {
  return NAV_SECTIONS.some((section) => section.bell === pageId);
}

/** The section a rail button opens. */
export function navSectionForRailId(railId: string): NavSection | undefined {
  return NAV_SECTIONS.find((section) => section.railId === railId);
}

/** A page's entry: a section page has no panel and no Back of its own. */
export function navPage(pageId: string): NavPage | undefined {
  const item = NAV_ITEM_PAGES[pageId];
  if (item) return item;
  const section = SECTION_BY_PAGE.get(pageId);
  return section ? { section, panel: 'none' } : undefined;
}

/**
 * Back parents for pages outside the sections: Back goes here, but no rail
 * button lights for them.
 */
const NAV_BACK_ONLY: Readonly<Record<string, string>> = {
  // Routines sit in the Quew workspace; a routine goes Back to the list.
  routines: 'agents',
  routine: 'routines',
  // An order goes Back to the order list; checkout to Explore, where
  // listings are found.
  order: 'orders',
  checkout: 'explore',
  // The teleprompter reads the orders' scripts.
  teleprompter: 'orders',
  // A Studio tool goes Back to the list of tools.
  'studio-tool': 'studio',
};

/** Where Back goes from a page with nothing behind it. */
export function navBackTarget(pageId: string): string | undefined {
  return navPage(pageId)?.back ?? NAV_BACK_ONLY[pageId];
}

/** The rail buttons on top, in order. Everything else is in More. */
export const NAV_RAIL_IDS: readonly string[] = NAV_SECTIONS.filter(
  (section) => section.placement === 'top'
).map((section) => section.railId);

/** The phone's bottom bar, in order: the same sections, Profile last. */
export const NAV_DOCK_IDS: readonly string[] = NAV_SECTIONS.map(
  (section) => section.railId
);
