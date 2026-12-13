import { throwOnErr } from '@core/util/result';
import { useQuery } from '@tanstack/solid-query';
import { listQuewdItems } from './api';
import type { QuewdKind } from './model';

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
