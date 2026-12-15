import { throwOnErr } from '@core/util/result';
import {
  type MediaSearchQuewdFile,
  searchClient,
} from '@service-search/client';
import { debounce } from '@solid-primitives/scheduled';
import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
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

  // Plain signals, not a query resource: reading a pending resource inside a
  // Suspense boundary would hide the text results until this request is back.
  const [found, setFound] = createSignal<MediaSearchQuewdFile[]>(NONE);
  createEffect(() => {
    const word = settled();
    if (!active() || !isMediaSearchText(word)) {
      setFound(NONE);
      return;
    }
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void (async () => {
      try {
        const reply = await throwOnErr(
          async () =>
            await searchClient.searchMedia(
              { query: word, limit: MEDIA_STRIP_LIMIT },
              { signal: controller.signal }
            )
        );
        if (!controller.signal.aborted) setFound(reply.quewdFiles);
      } catch {
        if (!controller.signal.aborted) setFound(NONE);
      }
    })();
  });

  return () => (active() && isMediaSearchText(text()) ? found() : NONE);
}
