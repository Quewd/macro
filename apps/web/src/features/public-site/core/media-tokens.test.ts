import { describe, expect, it } from 'vitest';
import { signMedia, signMediaUrl } from './media-tokens';

const CDN = 'https://media.example.com';
const SIGNED =
  'https://acct.r2.cloudflarestorage.com/media/cms/a.mp4?X-Amz-Signature=s';
const TOKENS = { expires: 9, urls: { 'cms/a.mp4': SIGNED } };

describe('signMedia', () => {
  it('swaps a slotted address for its presigned one', () => {
    expect(signMediaUrl(`${CDN}/cms/a.mp4?t={{t}}`, TOKENS)).toBe(SIGNED);
  });

  it('gives null for an address the service did not sign', () => {
    expect(signMediaUrl(`${CDN}/cms/b.mp4?t={{t}}`, TOKENS)).toBeNull();
  });

  it('leaves addresses without a slot alone', () => {
    expect(signMediaUrl('/posters/a.webp', TOKENS)).toBe('/posters/a.webp');
  });

  it('signs nested fields and keeps everything else', () => {
    expect(
      signMedia(
        [
          {
            title: 'x',
            width: 2,
            media4k: { loopH264Url: `${CDN}/cms/a.mp4?t={{t}}` },
          },
        ],
        TOKENS
      )
    ).toEqual([
      {
        title: 'x',
        width: 2,
        media4k: { loopH264Url: SIGNED },
      },
    ]);
  });
});
