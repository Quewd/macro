import { makePersistedState } from '@app/lib/persistence';
import { createRoot, createSignal } from 'solid-js';
import { z } from 'zod';
import type { QuewdSearchHit, QuewdSearchType } from './drive-api';

/** The filters on the Assets search: what the chips beside the search box set. */
export type SearchWhen = 'day' | 'week' | 'month' | 'year';

export const SEARCH_WHEN: SearchWhen[] = ['day', 'week', 'month', 'year'];

const DAY_MS = 24 * 60 * 60 * 1000;
const WHEN_MS: Record<SearchWhen, number> = {
  day: DAY_MS,
  week: 7 * DAY_MS,
  month: 30 * DAY_MS,
  year: 365 * DAY_MS,
};

const [searchType, setSearchType] = createSignal<QuewdSearchType>();
const [searchWhen, setSearchWhen] = createSignal<SearchWhen>();
/** Every library file is the signed-in person's own, so "me" keeps all of them. */
const [searchOwnedByMe, setSearchOwnedByMe] = createSignal(false);

/**
 * Whether the words were sent (Enter, "All results", a pick): only then do the
 * results take over the window. Before that, typing only offers suggestions.
 */
const [searchSubmitted, setSearchSubmitted] = createSignal(false);

export { searchSubmitted, setSearchSubmitted };

/** Drops every filter: a new search starts unfiltered. */
export const clearSearchFilters = () => {
  setSearchType(undefined);
  setSearchWhen(undefined);
  setSearchOwnedByMe(false);
};

export {
  searchOwnedByMe,
  searchType,
  searchWhen,
  setSearchOwnedByMe,
  setSearchType,
  setSearchWhen,
};

/**
 * Whether a hit passes the Date filter. A folder has no creation date in the
 * library, so a dated search leaves folders out.
 */
export function passesWhen(
  hit: QuewdSearchHit,
  when: SearchWhen | undefined,
  now = Date.now()
): boolean {
  if (!when) return true;
  const made = hit.metadata.createdAt;
  if (typeof made !== 'string') return false;
  const time = Date.parse(made);
  return Number.isFinite(time) && now - time <= WHEN_MS[when];
}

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
