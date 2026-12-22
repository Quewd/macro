import { throwOnErr } from '@core/util/result';
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/solid-query';
import {
  type HistoryCursor,
  type HistoryPage,
  nextHistoryCursor,
  type PendingRecord,
  type StudioGeneration,
} from '../core/history';
import { type ImageRequest, studioClient } from './client';
import { studioKeys } from './keys';

/** One tool's History, newest first, a page at a time. */
export const historyQueryOptions = (tool: string) =>
  infiniteQueryOptions({
    queryKey: studioKeys.history(tool).queryKey,
    queryFn: ({ pageParam }) =>
      throwOnErr(() => studioClient.history(tool, pageParam)),
    initialPageParam: undefined as HistoryCursor | undefined,
    getNextPageParam: (page: HistoryPage) => nextHistoryCursor(page),
  });

type HistoryData = InfiniteData<HistoryPage, HistoryCursor | undefined>;

/** Rewrite every cached page of one tool's History. */
function patchHistory(
  client: QueryClient,
  tool: string,
  patch: (rows: StudioGeneration[], pageIndex: number) => StudioGeneration[]
) {
  client.setQueryData<HistoryData>(
    studioKeys.history(tool).queryKey,
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page, index) => ({
          ...page,
          generations: patch(page.generations, index),
        })),
      }
  );
}

export function useHistory(tool: () => string) {
  return useInfiniteQuery(() => historyQueryOptions(tool()));
}

/** Put a newly made row at the top of its tool's History. */
function addToHistory(client: QueryClient, generation: StudioGeneration) {
  const loaded = client.getQueryData<HistoryData>(
    studioKeys.history(generation.tool).queryKey
  );
  if (!loaded) {
    return client.invalidateQueries({
      queryKey: studioKeys.history(generation.tool).queryKey,
    });
  }
  patchHistory(client, generation.tool, (rows, index) =>
    index === 0 ? [generation, ...rows] : rows
  );
}

/** Make a picture; the new row goes to the top of the image History. */
export function useGenerateImage() {
  const client = useQueryClient();
  return useMutation(() => ({
    mutationFn: (request: ImageRequest) =>
      throwOnErr(() => studioClient.generateImage(request)),
    onSuccess: (generation: StudioGeneration) =>
      addToHistory(client, generation),
  }));
}

/** Write the History row of an image made but not recorded (no new charge). */
export function useRecordImage() {
  const client = useQueryClient();
  return useMutation(() => ({
    mutationFn: (pending: PendingRecord) =>
      throwOnErr(() => studioClient.record(pending)),
    onSuccess: (generation: StudioGeneration) =>
      addToHistory(client, generation),
  }));
}

/** Remove a row from History (its Assets copy stays). */
export function useRemoveGeneration() {
  const client = useQueryClient();
  return useMutation(() => ({
    mutationFn: (generation: StudioGeneration) =>
      throwOnErr(() => studioClient.remove(generation.id)),
    onMutate: async (generation: StudioGeneration) => {
      const queryKey = studioKeys.history(generation.tool).queryKey;
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData<HistoryData>(queryKey);
      patchHistory(client, generation.tool, (rows) =>
        rows.filter((row) => row.id !== generation.id)
      );
      return { previous };
    },
    onError: (
      _error: unknown,
      generation: StudioGeneration,
      context: { previous: HistoryData | undefined } | undefined
    ) => {
      client.setQueryData(
        studioKeys.history(generation.tool).queryKey,
        context?.previous
      );
    },
  }));
}

/** Record a row's Assets copy in the History cache. */
export function rememberDocument(
  client: QueryClient,
  generation: StudioGeneration
) {
  patchHistory(client, generation.tool, (rows) =>
    rows.map((row) => (row.id === generation.id ? generation : row))
  );
}

/** Studio History may have new rows (an image made in chat or iQ). */
export function refreshStudioHistory(client: QueryClient) {
  return client.invalidateQueries({ queryKey: studioKeys.history._def });
}

/** The Assets folder Studio files into, or undefined before the first save. */
export function useAssetsFolder() {
  return useQuery(() => ({
    queryKey: studioKeys.assetsFolder.queryKey,
    queryFn: () => throwOnErr(() => studioClient.assetsFolder()),
  }));
}
