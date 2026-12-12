import { presignedFixture } from '@app/features/public-site/core/presigned-fixture';
import { MEDIA_TOKENS_URL } from '@app/features/public-site/queries/media-tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';
import subjects from '../../../../../../services/image_proxy_service/data/explore-media-subjects.json';
import { readExplore } from './explore-query';

const EXPIRES = 4_000_000_000;

function askedUrls(fetchSpy: { mock: { calls: unknown[][] } }) {
  return fetchSpy.mock.calls.map(([input]) =>
    String(input instanceof Request ? input.url : input)
  );
}

// Explore is quewd.com's front door. Its catalog and portfolio are V2's own
// data: the only request is V2's image proxy service, for media signatures.
describe('Explore data source', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks only V2 for media signatures and fills the page with them', async () => {
    const signed = presignedFixture(subjects, EXPIRES);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(signed), {
          headers: { 'content-type': 'application/json' },
        })
    );
    const content = (await readExplore())._unsafeUnwrap();
    expect(askedUrls(fetchSpy)).toEqual([MEDIA_TOKENS_URL]);
    expect(content.top).toHaveLength(6);
    expect(content.services).toHaveLength(6);
    expect(content.offers).toHaveLength(12);
    expect(content.offers.every((offer) => offer.priceCents)).toBe(true);
    expect(content.shorts.length).toBeGreaterThan(5);
    expect(content.content.length).toBeGreaterThan(5);
    for (const tile of [...content.top, ...content.shorts]) {
      expect(tile.media.src).toContain('X-Amz-Signature=sig');
    }
  });

  it('plays the bundled signed media when V2 answers 503', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('', { status: 503 }));
    const content = (await readExplore())._unsafeUnwrap();
    for (const url of askedUrls(fetchSpy)) expect(url).toBe(MEDIA_TOKENS_URL);
    expect(content.shorts.length).toBeGreaterThan(5);
    for (const tile of [...content.top, ...content.shorts]) {
      expect(tile.media.src).toMatch(/[?&]t=\d+\.guest\.[\w-]+/);
    }
  });

  it('plays the bundled signed media when the network is off', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new Error('network is off')
    );
    const content = (await readExplore())._unsafeUnwrap();
    expect(content.top.length).toBeGreaterThan(0);
    expect(content.top[0]?.media.src).toMatch(/[?&]t=\d+\.guest\./);
  });
});
