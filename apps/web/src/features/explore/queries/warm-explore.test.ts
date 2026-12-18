import { presignedFixture } from '@app/features/public-site/core/presigned-fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import subjects from '../../../../../../services/image_proxy_service/data/explore-media-subjects.json';

describe('warming Explore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });
  afterEach(() => vi.restoreAllMocks());

  it('starts the posters of the cards the page opens on', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify(presignedFixture(subjects, 4_000_000_000)),
          {
            headers: { 'content-type': 'application/json' },
          }
        )
    );
    const asked: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(value: string) {
          asked.push(value);
        }
      }
    );
    const { warmExplore } = await import('./warm-explore');
    await warmExplore();
    expect(asked.length).toBeGreaterThanOrEqual(3);
    expect(asked.length).toBeLessThanOrEqual(7);
    for (const url of asked) expect(url).toContain('X-Amz-Signature=sig');
    vi.unstubAllGlobals();
  });
});
