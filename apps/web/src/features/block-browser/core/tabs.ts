/**
 * The tabs of one browser panel, like the tab row of Codex's in-app browser:
 * web pages, and new tabs that show the launcher until something is picked.
 * Each web tab has its own native page (`nativeId`), kept while it is open.
 */
export type PanelTab =
  | { key: string; kind: 'web'; nativeId: string; url: string; title: string }
  | { key: string; kind: 'new' };

export type PanelTabs = { tabs: readonly PanelTab[]; active: string };

export function webTab(nativeId: string, url: string): PanelTab {
  return { key: nativeId, kind: 'web', nativeId, url, title: '' };
}

export function newTab(key: string): PanelTab {
  return { key, kind: 'new' };
}

export function startTabs(first: PanelTab): PanelTabs {
  return { tabs: [first], active: first.key };
}

/** Adds `tab` after the last one and shows it. */
export function addTab(state: PanelTabs, tab: PanelTab): PanelTabs {
  return { tabs: [...state.tabs, tab], active: tab.key };
}

export function selectTab(state: PanelTabs, key: string): PanelTabs {
  if (!state.tabs.some((tab) => tab.key === key)) return state;
  return { ...state, active: key };
}

/**
 * Closes tab `key`. Closing the shown tab shows its right neighbour, else its
 * left one. Undefined when it was the last tab: the panel closes with it.
 */
export function closeTab(state: PanelTabs, key: string): PanelTabs | undefined {
  const at = state.tabs.findIndex((tab) => tab.key === key);
  if (at === -1) return state;
  const tabs = state.tabs.filter((tab) => tab.key !== key);
  if (tabs.length === 0) return undefined;
  if (state.active !== key) return { tabs, active: state.active };
  const next = tabs[Math.min(at, tabs.length - 1)];
  return { tabs, active: next.key };
}

/** Turns new tab `key` into a web page, keeping its place in the row. */
export function openInTab(
  state: PanelTabs,
  key: string,
  nativeId: string,
  url: string
): PanelTabs {
  return {
    tabs: state.tabs.map((tab) =>
      tab.key === key && tab.kind === 'new'
        ? { ...webTab(nativeId, url), key }
        : tab
    ),
    active: state.active,
  };
}

/** What the page in `nativeId` now shows. */
export function updatePage(
  state: PanelTabs,
  nativeId: string,
  page: { url?: string; title?: string }
): PanelTabs {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    if (tab.kind !== 'web' || tab.nativeId !== nativeId) return tab;
    const url = page.url ?? tab.url;
    const title = page.title ?? tab.title;
    if (url === tab.url && title === tab.title) return tab;
    changed = true;
    return { ...tab, url, title };
  });
  return changed ? { tabs, active: state.active } : state;
}

/** The host a page's address pill shows: `app.example.com`. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

/** A tab's label: its page title, else its host; undefined for a new tab. */
export function tabLabel(tab: PanelTab): string | undefined {
  if (tab.kind === 'new') return;
  return tab.title.trim() || hostOf(tab.url) || undefined;
}
