import { describe, expect, it } from 'vitest';
import { signMedia, signMediaUrl } from './media-tokens';

const CDN = 'https://media.example.com';
const TOKENS = { expires: 9, tokens: { 'cms/a.mp4': '9.guest.a' } };

describe('signMedia', () => {
  it('puts the token in a slotted address', () => {
    expect(signMediaUrl(`${CDN}/cms/a.mp4?t={{t}}`, TOKENS)).toBe(
      `${CDN}/cms/a.mp4?t=9.guest.a`
    );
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
        media4k: { loopH264Url: `${CDN}/cms/a.mp4?t=9.guest.a` },
      },
    ]);
  });
});
