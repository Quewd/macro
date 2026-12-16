import { ok } from 'neverthrow';
import { afterEach, expect, it, vi } from 'vitest';

const location = vi.hoisted(() => ({ url: '' }));
vi.mock('../client', () => ({
  storageServiceClient: {
    getDocumentLocation: Object.assign(
      async () =>
        ok({ data: { type: 'presignedUrl', presignedUrl: location.url } }),
      { invalidate: () => undefined }
    ),
  },
}));

import { getPresignedUrl } from './presignedUrl';

afterEach(() => vi.unstubAllEnvs());

it('gives a local-stack media URL on the page origin, which proxies it', async () => {
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  location.url =
    'https://localhost:8090/local-storage/doc-storage/u/doc/54?X-Amz-Signature=abc';
  expect(await getPresignedUrl({ documentId: 'doc', versionId: 54 })).toBe(
    `${globalThis.location.origin}/local-storage/doc-storage/u/doc/54?X-Amz-Signature=abc`
  );
});

it('gives real storage URLs unchanged', async () => {
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  location.url =
    'https://doc-storage.s3.amazonaws.com/u/doc/54?X-Amz-Signature=abc';
  expect(await getPresignedUrl({ documentId: 'doc', versionId: 54 })).toBe(
    location.url
  );
});

it('uses the link it is given when the device clock is ahead of every link', async () => {
  location.url =
    'https://files.example.com/doc-storage/u/doc/54?Expires=1000&Signature=abc&Key-Pair-Id=k';
  expect(await getPresignedUrl({ documentId: 'doc', versionId: 54 })).toBe(
    location.url
  );
});
