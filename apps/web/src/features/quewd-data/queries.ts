import { throwOnErr } from '@core/util/result';
import { useQuery } from '@tanstack/solid-query';
import { listQuewdFilesIn, listQuewdItems, type QuewdFilePlace } from './api';
import type { QuewdKind } from './model';
import { listPacks, listSounds, type SoundQuery } from './sounds-api';

/** Link rows of one kind. Empty until loaded; `ready` says which. */
export function useQuewdItems(kind: QuewdKind) {
  const query = useQuery(() => ({
    queryKey: ['quewd', 'items', kind],
    queryFn: async () =>
      (await throwOnErr(async () => await listQuewdItems(kind))).items,
    // The file list is about 40 MB at 100,000 files: do not refetch it on every
    // focus; Refresh (or a page load) reads it again.
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  }));
  return {
    items: () => query.data ?? [],
    ready: () => query.isSuccess,
    error: () => query.isError,
    retry: () => void query.refetch(),
  };
}

/**
 * The imported files of the place on screen; nothing is asked while `place` is
 * undefined. Use this, not `useQuewdItems('file')`, to show a folder: the whole
 * list is 50 MB at 113,000 files and froze the page for over a second. `all`
 * is that whole list, for a search over every name.
 */
export function useQuewdFiles(place: () => QuewdFilePlace | 'all' | undefined) {
  const query = useQuery(() => {
    const at = place();
    return {
      // `all` shares its answer with `useQuewdItems('file')`.
      queryKey: [
        'quewd',
        'items',
        'file',
        ...(at === 'all' ? [] : [at ?? 'none']),
      ],
      queryFn: async () => {
        if (!at) return [];
        const ask = () =>
          at === 'all' ? listQuewdItems('file') : listQuewdFilesIn(at);
        return (await throwOnErr(async () => await ask())).items;
      },
      enabled: at !== undefined,
      staleTime: 10 * 60_000,
      refetchOnWindowFocus: false,
    };
  });
  return {
    // Read only once loaded: reading earlier suspends, and every folder opened
    // would blank the page around it.
    items: () => (query.isSuccess ? query.data : []),
    ready: () => query.isSuccess,
    error: () => query.isError,
    retry: () => void query.refetch(),
  };
}

/** The owned SFX packs and their folders. Owner-only; empty for anyone else. */
export function useSoundPacks() {
  return useQuery(() => ({
    queryKey: ['quewd', 'sounds', 'packs'],
    queryFn: async () =>
      (await throwOnErr(async () => await listPacks())).packs,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  }));
}

/** One page of owned sounds for the live search/filter. Owner-only. */
export function useSounds(query: () => SoundQuery) {
  return useQuery(() => ({
    queryKey: ['quewd', 'sounds', 'list', query()],
    queryFn: async () =>
      await throwOnErr(async () => await listSounds(query())),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  }));
}
