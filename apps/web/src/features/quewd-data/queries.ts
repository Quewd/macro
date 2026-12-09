import { throwOnErr } from '@core/util/result';
import { useQuery } from '@tanstack/solid-query';
import { listQuewdItems } from './api';
import type { QuewdKind } from './model';

/** Link rows of one kind. Empty until loaded; `ready` says which. */
export function useQuewdItems(kind: QuewdKind) {
  const query = useQuery(() => ({
    queryKey: ['quewd', 'items', kind],
    queryFn: async () => (await throwOnErr(async () => await listQuewdItems(kind))).items,
    staleTime: 60_000,
  }));
  return {
    items: () => query.data ?? [],
    ready: () => query.isSuccess,
    error: () => query.isError,
    retry: () => void query.refetch(),
  };
}
