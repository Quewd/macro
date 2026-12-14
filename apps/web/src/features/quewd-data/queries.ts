import { throwOnErr } from '@core/util/result';
import { useQuery } from '@tanstack/solid-query';
import { listQuewdItems } from './api';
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
