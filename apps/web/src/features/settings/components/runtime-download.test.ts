import { describe, expect, it } from 'vitest';
import { isDownloadAvailable } from './runtime-download';

const answer = (status: number, body: string): typeof fetch =>
  (async () => new Response(body, { status })) as typeof fetch;

describe('isDownloadAvailable', () => {
  it('is true when latest.json answers 200 with a tag', async () => {
    expect(
      await isDownloadAvailable(
        '/x',
        answer(200, '{"tag_name":"v2026.12.19.0"}')
      )
    ).toBe(true);
  });

  it('is false for a redirect, a 404, the app page, or a network error', async () => {
    expect(await isDownloadAvailable('/x', answer(302, ''))).toBe(false);
    expect(await isDownloadAvailable('/x', answer(404, 'no'))).toBe(false);
    expect(await isDownloadAvailable('/x', answer(200, '<html></html>'))).toBe(
      false
    );
    expect(
      await isDownloadAvailable('/x', (async () => {
        throw new Error('offline');
      }) as typeof fetch)
    ).toBe(false);
  });
});
