import { throwOnErr } from '@core/util/result';
import {
  type MediaSearchQuewdFile,
  searchClient,
} from '@service-search/client';
import { debounce } from '@solid-primitives/scheduled';
import { useQuery } from '@tanstack/solid-query';
import { type Accessor, createEffect, createSignal } from 'solid-js';
import { isMediaSearchText, MEDIA_STRIP_LIMIT } from './media-search-files';

/** How long typing pauses before the media search is asked. */
const TYPING_PAUSE_MS = 350;

const NONE: MediaSearchQuewdFile[] = [];

/**
 * Imported photos and videos whose picture matches `text`, loaded on their
 * own: the text search never waits for them, and when the feature is off, the
 * encoder is down or the request fails the list is simply empty. No retries,
 * no error state: the strip is an addition.
 */
export function useMediaSearchFiles(
  text: Accessor<string>,
  active: Accessor<boolean>
): Accessor<MediaSearchQuewdFile[]> {
  const [settled, setSettled] = createSignal('');
  const settle = debounce(
    (value: string) => setSettled(value),
    TYPING_PAUSE_MS
  );
  createEffect(() => settle(text().trim()));

  const query = useQuery(() => ({
    queryKey: ['search', 'media', settled()] as const,
    queryFn: async ({ signal }) =>
      (
        await throwOnErr(
          async () =>
            await searchClient.searchMedia(
              { query: settled(), limit: MEDIA_STRIP_LIMIT },
              { signal }
            )
        )
      ).quewdFiles,
    enabled: active() && isMediaSearchText(settled()),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    throwOnError: false,
  }));

  return () =>
    active() && isMediaSearchText(text()) && !query.isError
      ? (query.data ?? NONE)
      : NONE;
}
