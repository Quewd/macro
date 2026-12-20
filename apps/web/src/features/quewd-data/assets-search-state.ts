import { makePersistedState } from '@app/lib/persistence';
import { createRoot, createSignal } from 'solid-js';
import { z } from 'zod';
import type { QuewdSearchType } from './drive-api';
import type { LibraryFacets } from './library-filter';

/**
 * The filters on the Assets library search, set from the page's controls
 * menu (Filter files): the one kind the server narrows to, and the Type and
 * Modified choices the results are tested against.
 */
const [searchType, setSearchType] = createSignal<QuewdSearchType>();
const [searchFacets, setSearchFacets] = createSignal<LibraryFacets>({});

/**
 * Whether the words were sent (Enter, "All results", a pick): only then do the
 * results take over the window. Before that, typing only offers suggestions.
 */
const [searchSubmitted, setSearchSubmitted] = createSignal(false);

export {
  searchFacets,
  searchSubmitted,
  searchType,
  setSearchFacets,
  setSearchSubmitted,
  setSearchType,
};

const RECENT_KEY = 'quewd:assets-search:recent';
const RECENT_MAX = 8;
const RECENT_SCHEMA = z.array(z.string());

const [recent, setRecent] = createRoot(() =>
  makePersistedState(createSignal<string[]>([]), {
    storages: {
      restore: () => {
        try {
          const parsed = RECENT_SCHEMA.safeParse(
            JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
          );
          return parsed.success ? parsed.data : undefined;
        } catch {
          return undefined;
        }
      },
      write: (value) => localStorage.setItem(RECENT_KEY, JSON.stringify(value)),
    },
  })
);

const saveRecent = (next: string[]) => setRecent(next);

/** The searches run before, newest first. */
export const recentSearches = recent;

/** Remembers a search that was run: moved to the top, the oldest dropped. */
export function rememberSearch(query: string) {
  const word = query.trim();
  if (word.length < 2) return;
  saveRecent(
    [word, ...recent().filter((other) => other !== word)].slice(0, RECENT_MAX)
  );
}

export const forgetSearch = (query: string) =>
  saveRecent(recent().filter((other) => other !== query));
