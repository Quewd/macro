import { expect, it, vi } from 'vitest';

vi.mock('@service-storage/client', () => ({ storageServiceClient: {} }));
vi.mock('@core/util/localStorageUrl', () => ({
  localStorageUrlForPage: (u: string) => u,
  pageStorageContext: () => ({}),
}));

import {
  createThumbnailUrlCache,
  signedUrlExpiryMs,
} from './thumbnail-url-cache';

const signed = (expiresUnix: number) =>
  `https://s3.example/x?Expires=${expiresUnix}&Signature=a`;

it('asks once per document however many tiles ask, and reuses the answer', async () => {
  const lookup = vi.fn(async () => signed(9_999_999_999));
  const cache = createThumbnailUrlCache(lookup);
  await Promise.all([cache.get('a'), cache.get('a'), cache.get('a')]);
  await cache.get('a');
  expect(lookup).toHaveBeenCalledTimes(1);
});

it('looks a document up again once its signed URL has expired', async () => {
  let clock = 1_000_000_000_000;
  const lookup = vi.fn(async () => signed(clock / 1000 + 120));
  const cache = createThumbnailUrlCache(lookup, () => clock);
  await cache.get('a');
  clock += 60_000;
  await cache.get('a');
  expect(lookup).toHaveBeenCalledTimes(1);
  clock += 60_000; // now inside the 30 s margin before expiry
  await cache.get('a');
  expect(lookup).toHaveBeenCalledTimes(2);
});

it('never has more than 6 lookups in flight', async () => {
  let active = 0;
  let peak = 0;
  const lookup = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return signed(9_999_999_999);
  };
  const cache = createThumbnailUrlCache(lookup);
  await Promise.all(Array.from({ length: 30 }, (_, i) => cache.get(`d${i}`)));
  expect(peak).toBeLessThanOrEqual(6);
});

it('answers undefined, not an error, when the lookup fails or is denied', async () => {
  const cache = createThumbnailUrlCache(async () => {
    throw new Error('403');
  });
  expect(await cache.get('a')).toBeUndefined();
});

it('reads expiry from legacy and v4 signed URLs', () => {
  expect(signedUrlExpiryMs('https://x/y?Expires=2000')).toBe(
    (2000 - 30) * 1000
  );
  expect(
    signedUrlExpiryMs(
      'https://x/y?X-Amz-Date=20260101T000000Z&X-Amz-Expires=300'
    )
  ).toBe(Date.UTC(2026, 0, 1) + 270_000);
  expect(signedUrlExpiryMs('https://x/y')).toBeUndefined();
});
