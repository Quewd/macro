import { platformFetch } from '@core/util/platformFetch';
import { expect, it, vi } from 'vitest';
import {
  fetchPresigned,
  fetchPresignedBlobWithProgress,
} from './fetchPresigned';

vi.mock('@core/util/platformFetch', () => ({
  platformFetch: vi.fn(async () => new Response('x')),
}));

it('never reuses what a player cached without CORS', async () => {
  await fetchPresigned('https://files.test/a', 'blob');
  await fetchPresignedBlobWithProgress('https://files.test/a', () => {});
  const sent = vi.mocked(platformFetch).mock.calls.map(([, init]) => init);
  expect(sent).toEqual([{ cache: 'no-store' }, { cache: 'no-store' }]);
});
