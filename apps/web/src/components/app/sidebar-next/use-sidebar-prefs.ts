import { createAssertedContextProvider } from '@core/context/createContext';
import { createSignal, onMount } from 'solid-js';
import { SIDEBAR_NEXT_NAV_ITEMS } from './nav-items';
import { NAV_RAIL_IDS } from './nav-map';

const STORAGE_KEY = 'macro:sidebar:prefs';
const LEGACY_PINNED_KEY = 'macro:sidebar:pinned-items';

/**
 * Items hidden from the rail by default (reachable via the More menu): every
 * destination that is not a section button in the nav map.
 */
export const DEFAULT_HIDDEN_IDS: readonly string[] = SIDEBAR_NEXT_NAV_ITEMS.map(
  (item) => item.id
).filter((id) => !NAV_RAIL_IDS.includes(id));

/** Prefs saved before the nav map (version 3) start over from the map. */
const PREFS_VERSION = 3;

export type SidebarPrefs = {
  /** Item ids hidden from the outer rail. */
  hidden: Set<string>;
  /** Custom rail order. Missing ids fall back to the default catalog order. */
  order: string[];
};

type StoredPrefs = {
  version?: 1 | 2 | 3;
  hidden?: string[];
  order?: string[];
};

/**
 * Destinations added to More after people saved their prefs. A saved
 * choice that never mentions one keeps it in More instead of putting it on
 * the rail; once the person places it, their choice stands.
 */
const MORE_ONLY_ADDITIONS: readonly string[] = ['studio'];

function withMoreOnlyAdditions(
  hidden: Set<string>,
  order: readonly string[]
): Set<string> {
  for (const id of MORE_ONLY_ADDITIONS) {
    if (!hidden.has(id) && !order.includes(id)) hidden.add(id);
  }
  return hidden;
}

function defaultPrefs(): SidebarPrefs {
  return {
    hidden: new Set(DEFAULT_HIDDEN_IDS),
    order: [...NAV_RAIL_IDS],
  };
}

/**
 * The saved preferences, read from this device's storage. The app reads them
 * outside the sidebar too, to find the default page.
 */
export function loadSidebarPrefs(): SidebarPrefs {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as StoredPrefs;
      // The nav map replaced the old rail; earlier choices start over from it.
      if ((parsed.version ?? 0) < PREFS_VERSION) return defaultPrefs();
      const order = Array.isArray(parsed.order) ? parsed.order : [];
      return {
        hidden: withMoreOnlyAdditions(new Set(parsed.hidden ?? []), order),
        order,
      };
    }

    // Migrate the short-lived pinned-items key (calls/reviews only).
    const legacy = localStorage.getItem(LEGACY_PINNED_KEY);
    if (legacy) {
      const pinned = JSON.parse(legacy);
      if (Array.isArray(pinned)) {
        const pinnedSet = new Set(pinned as string[]);
        const hidden = DEFAULT_HIDDEN_IDS.filter((id) => !pinnedSet.has(id));
        localStorage.removeItem(LEGACY_PINNED_KEY);
        const prefs = { hidden: new Set(hidden), order: [] as string[] };
        savePrefs(prefs);
        return prefs;
      }
    }
  } catch {
    // Ignore parse errors
  }
  return defaultPrefs();
}

function savePrefs(prefs: SidebarPrefs): void {
  try {
    const payload: StoredPrefs = {
      version: PREFS_VERSION,
      hidden: [...prefs.hidden],
      order: prefs.order,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export const [SidebarPrefsProvider, useSidebarPrefs] =
  createAssertedContextProvider('SidebarPrefs', () => {
    const [prefs, setPrefs] = createSignal<SidebarPrefs>(defaultPrefs());
    onMount(() => setPrefs(loadSidebarPrefs()));

    function updatePrefs(
      mutator: (current: SidebarPrefs) => SidebarPrefs
    ): void {
      setPrefs((current) => {
        const next = mutator(current);
        savePrefs(next);
        return next;
      });
    }

    /** Hide an item from the outer rail. */
    function hideSidebarItem(itemId: string): void {
      updatePrefs((current) => {
        const hidden = new Set(current.hidden);
        hidden.add(itemId);
        return { ...current, hidden };
      });
    }

    /** Show an item on the outer rail. */
    function showSidebarItem(itemId: string): void {
      updatePrefs((current) => {
        const hidden = new Set(current.hidden);
        hidden.delete(itemId);
        return { ...current, hidden };
      });
    }

    /** Toggle whether an item is visible on the outer rail. */
    function setSidebarItemVisible(itemId: string, visible: boolean): void {
      if (visible) showSidebarItem(itemId);
      else hideSidebarItem(itemId);
    }

    /** Reorder items by moving the item at `fromIndex` to `toIndex`. */
    function reorderSidebarItems(
      fromIndex: number,
      toIndex: number,
      orderIds: readonly string[]
    ): void {
      if (fromIndex === toIndex) return;
      if (fromIndex < 0 || toIndex < 0) return;
      if (fromIndex >= orderIds.length || toIndex >= orderIds.length) return;

      const nextOrder = [...orderIds];
      const [removed] = nextOrder.splice(fromIndex, 1);
      nextOrder.splice(toIndex, 0, removed);

      updatePrefs((current) => ({ ...current, order: nextOrder }));
    }

    return {
      prefs,
      hideSidebarItem,
      setSidebarItemVisible,
      reorderSidebarItems,
    };
  });
