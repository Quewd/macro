import { fireAndForget } from '@core/util/fireAndForget';
import { throwOnErr } from '@core/util/result';
import {
  type QueryClient,
  queryOptions,
  useQuery,
  useQueryClient,
} from '@tanstack/solid-query';
import { listQuewdFilesIn, listQuewdItems, type QuewdFilePlace } from './api';
import { type QuewdSearchType, quewdDrive } from './drive-api';
import type { QuewdItem, QuewdKind } from './model';
import { listPacks, listSounds, type SoundQuery } from './sounds-api';

/**
 * A list handed to the page as is. The query keeps each answer in a store,
 * and making that store walks every row: at 25,000 folders about 25 ms for
 * each place that asks, again on every answer. A class is left unwalked.
 */
class Rows {
  constructor(readonly items: QuewdItem[]) {}
}
// One function for every query, so each answer is boxed once per observer.
const boxRows = (items: QuewdItem[]) => new Rows(items);

const quewdItemsOptions = (kind: QuewdKind) =>
  queryOptions({
    queryKey: ['quewd', 'items', kind],
    queryFn: async () =>
      (await throwOnErr(async () => await listQuewdItems(kind))).items,
    select: boxRows,
    // The file list is about 40 MB at 100,000 files: do not refetch it on every
    // focus; Refresh (or a page load) reads it again.
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });

/** Link rows of one kind. Empty until loaded; `ready` says which. */
export function useQuewdItems(kind: QuewdKind) {
  const query = useQuery(() => quewdItemsOptions(kind));
  return {
    items: (): QuewdItem[] => query.data?.items ?? [],
    ready: () => query.isSuccess,
    error: () => query.isError,
    retry: () => fireAndForget(query.refetch(), 'queries'),
  };
}

const FILES_FRESH_MS = 10 * 60_000;
const ALL_FILES_KEY = ['quewd', 'items', 'file'];

/** The files of a place out of the whole list. Loose files need the folder
 * list to tell, so there the caller picks them out, as it always did. */
const filesIn = (place: QuewdFilePlace, all: QuewdItem[]) =>
  place === 'loose'
    ? all
    : all.filter((file) => file.metadata.folderId === place.folderId);

/** One place's files: from the whole list when it is fresh, else asked. */
const readPlace = async (
  client: QueryClient,
  at: QuewdFilePlace
): Promise<QuewdItem[]> => {
  // A whole list already here holds this place too.
  const all = client.getQueryState<QuewdItem[]>(ALL_FILES_KEY);
  if (
    all?.data &&
    !all.isInvalidated &&
    Date.now() - all.dataUpdatedAt < FILES_FRESH_MS
  )
    return filesIn(at, all.data);
  const answer = await throwOnErr(async () => await listQuewdFilesIn(at));
  if (answer.scoped) return answer.items;
  // An older server sent every file: keep that once, not once per folder.
  client.setQueryData(ALL_FILES_KEY, answer.items);
  return filesIn(at, answer.items);
};

const quewdFilesOptions = (
  client: QueryClient,
  at: QuewdFilePlace | undefined
) =>
  queryOptions({
    queryKey: [...ALL_FILES_KEY, at ?? 'none'],
    queryFn: async () => (at ? await readPlace(client, at) : []),
    enabled: at !== undefined,
    select: boxRows,
    staleTime: FILES_FRESH_MS,
    refetchOnWindowFocus: false,
  });

/**
 * The imported files of the place on screen; nothing is asked while `place` is
 * undefined. Use this, not `useQuewdItems('file')`, to show a folder: the whole
 * list is 50 MB at 113,000 files and froze the page for over a second.
 */
export function useQuewdFiles(place: () => QuewdFilePlace | undefined) {
  const client = useQueryClient();
  const query = useQuery(() => quewdFilesOptions(client, place()));
  return {
    // Read only once loaded: reading earlier suspends, and every folder opened
    // would blank the page around it.
    items: (): QuewdItem[] => (query.isSuccess ? query.data.items : []),
    ready: () => query.isSuccess,
    error: () => query.isError,
    retry: () => fireAndForget(query.refetch(), 'queries'),
  };
}

/** The owned SFX packs and their folders. Owner-only; empty for anyone else. */
export function useSoundPacks() {
  return useQuery(() => SOUND_PACKS_OPTIONS);
}

const SOUND_PACKS_OPTIONS = queryOptions({
  queryKey: ['quewd', 'sounds', 'packs'],
  queryFn: async () => (await throwOnErr(async () => await listPacks())).packs,
  staleTime: 10 * 60_000,
  refetchOnWindowFocus: false,
});

const soundsOptions = (query: SoundQuery) =>
  queryOptions({
    queryKey: ['quewd', 'sounds', 'list', query],
    queryFn: async () => await throwOnErr(async () => await listSounds(query)),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

/** One page of owned sounds for the live search/filter. Owner-only. */
export function useSounds(query: () => SoundQuery) {
  return useQuery(() => soundsOptions(query()));
}

/** One library search, shared by the search bar's suggestions and the results. */
export const quewdSearchOptions = (
  word: string,
  type: QuewdSearchType | undefined,
  enabled: boolean
) =>
  queryOptions({
    queryKey: ['quewd', 'search', word, type ?? ''],
    queryFn: () => quewdDrive().search(word, type),
    enabled,
    staleTime: 30_000,
  });
