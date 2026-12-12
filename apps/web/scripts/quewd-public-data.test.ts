import { describe, expect, it } from 'vitest';
import {
  mediaSubject,
  signMediaUrl,
} from '../src/features/public-site/core/media-tokens';
import { trimPortfolioItem, unsignMediaUrl, unsignText } from './quewd-public-data';

const CDN = 'https://media.example.com';

describe('unsignMediaUrl', () => {
  it('drops a file token and signs over the file key', () => {
    const key = 'cms/m4k-v1/clip-ab12/loop-v3-720-h264.mp4';
    expect(unsignMediaUrl(`${CDN}/${key}?t=1801440000.guest.old`)).toEqual({
      url: `${CDN}/${key}?t={{t}}`,
      subject: key,
    });
  });

  it('drops a folder grant and signs over the folder', () => {
    const scope = 'cms/m4k-v1/clip-ab12/';
    expect(
      unsignMediaUrl(`${CDN}/_t/1801440000.guest.old/${scope}hls/master.m3u8`)
    ).toEqual({ url: `${CDN}/_t/{{t}}/${scope}hls/master.m3u8`, subject: scope });
  });

  it('leaves an unsigned address alone', () => {
    expect(unsignMediaUrl(`${CDN}/a.png`)).toBeNull();
  });

  it('unsigns every address of a srcset', () => {
    const subjects = new Set<string>();
    const out = unsignText(
      `${CDN}/cms/a.jpg?t=1.guest.x 1x, ${CDN}/cms/b.jpg?t=1.guest.y 2x`,
      subjects
    );
    expect(out).toBe(`${CDN}/cms/a.jpg?t={{t}} 1x, ${CDN}/cms/b.jpg?t={{t}} 2x`);
    expect([...subjects]).toEqual(['cms/a.jpg', 'cms/b.jpg']);
  });

  // The page signs what the script unsigned: same subject on both sides.
  it('round-trips through the page signer', () => {
    for (const signed of [
      `${CDN}/cms/m4k-v1/c/loop.mp4?t=1.guest.x`,
      `${CDN}/_t/1.guest.x/cms/m4k-v1/c/hls/index.m3u8`,
    ]) {
      const unsigned = unsignMediaUrl(signed);
      if (!unsigned) throw new Error('expected a token');
      expect(mediaSubject(unsigned.url)).toBe(unsigned.subject);
      expect(
        signMediaUrl(unsigned.url, {
          expires: 9,
          tokens: { [unsigned.subject]: '9.guest.new' },
        })
      ).toBe(signed.replace('1.guest.x', '9.guest.new'));
    }
  });
});

describe('trimPortfolioItem', () => {
  it('takes the whole mp4 over a playlist', () => {
    const media4k = { scrubUrl: 'whole.mp4' };
    expect(
      trimPortfolioItem({ videoUrl: 'hls/index.m3u8', media4k }).videoUrl
    ).toBe('whole.mp4');
    expect(trimPortfolioItem({ videoUrl: 'full.mp4', media4k }).videoUrl).toBe(
      'full.mp4'
    );
  });

  it('keeps only what the pages show', () => {
    const trimmed = trimPortfolioItem({
      id: 'a',
      slug: 'a',
      title: 'A',
      width: 1,
      height: 1,
      saveCount: 3,
      saved: true,
      sourceTerms: 'https://www.fiverr.com/x',
      creator: { name: 'N', href: '/@n', userId: 'u', avatarUrl: 'f.png' },
      media4k: { loopH264Url: 'x', hlsUrl: 'y' },
    });
    expect(trimmed).toEqual({
      id: 'a',
      slug: 'a',
      title: 'A',
      width: 1,
      height: 1,
      creator: { name: 'N', href: '/@n' },
      media4k: { loopH264Url: 'x' },
    });
  });
});
