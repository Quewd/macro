import {
  localStorageUrlForPage,
  pageStorageContext,
} from '@core/util/localStorageUrl';
import { storageServiceClient } from '@service-storage/client';

/** Seconds before a signed URL's own expiry that we stop reusing it. */
const EXPIRE_MARGIN_SECONDS = 30;
/** Cap on simultaneous location lookups, so a long grid never floods the API. */
const MAX_CONCURRENT_LOOKUPS = 6;

type Entry = { url: string; expiresAtMs: number | undefined };

/** Expiry of a signed URL in ms, or undefined when it carries none. */
export function signedUrlExpiryMs(url: string): number | undefined {
  try {
    const params = new URL(url).searchParams;
    const unixSeconds = Number(params.get('Expires'));
    if (Number.isFinite(unixSeconds) && unixSeconds > 0)
      return (unixSeconds - EXPIRE_MARGIN_SECONDS) * 1000;
    const amzDate = params.get('X-Amz-Date');
    const amzExpires = Number(params.get('X-Amz-Expires'));
    const m = amzDate?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (m && Number.isFinite(amzExpires) && amzExpires > 0) {
      const start = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
      return start + (amzExpires - EXPIRE_MARGIN_SECONDS) * 1000;
    }
  } catch {
    // not an absolute URL: treat as having no expiry
  }
  return undefined;
}

export type ThumbnailUrlCache = ReturnType<typeof createThumbnailUrlCache>;

/**
 * Signed-URL lookups for tile previews: one request per document however many
 * tiles ask, at most a few in flight, and a URL is looked up again once it
 * has expired. The lookup is the same call opening the file makes, so access
 * is checked exactly as for opening it.
 */
export function createThumbnailUrlCache(
  lookup: (documentId: string) => Promise<string | undefined>,
  now: () => number = Date.now
) {
  const done = new Map<string, Entry>();
  const pending = new Map<string, Promise<string | undefined>>();
  const waiting: Array<() => void> = [];
  let active = 0;

  const slot = async () => {
    if (active >= MAX_CONCURRENT_LOOKUPS)
      await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
  };
  const release = () => {
    active--;
    waiting.shift()?.();
  };

  const fresh = (entry: Entry | undefined) =>
    entry !== undefined &&
    (entry.expiresAtMs === undefined || entry.expiresAtMs > now());

  return {
    get(documentId: string): Promise<string | undefined> {
      const cached = done.get(documentId);
      if (cached && fresh(cached)) return Promise.resolve(cached.url);
      const inFlight = pending.get(documentId);
      if (inFlight) return inFlight;
      const request = (async () => {
        await slot();
        try {
          const url = await lookup(documentId);
          if (url)
            done.set(documentId, { url, expiresAtMs: signedUrlExpiryMs(url) });
          else done.delete(documentId);
          return url;
        } catch {
          return undefined;
        } finally {
          release();
          pending.delete(documentId);
        }
      })();
      pending.set(documentId, request);
      return request;
    },
    /** Forget a URL that failed to load (expired early), so the next ask refreshes it. */
    forget(documentId: string) {
      done.delete(documentId);
    },
  };
}

async function lookupDocumentUrl(
  documentId: string
): Promise<string | undefined> {
  const location = await storageServiceClient.getDocumentLocation({
    documentId,
  });
  if (location.isErr()) return undefined;
  const { data } = location.value;
  if (data.type !== 'presignedUrl') return undefined;
  return localStorageUrlForPage(data.presignedUrl, pageStorageContext());
}

export const thumbnailUrls = createThumbnailUrlCache(lookupDocumentUrl);
