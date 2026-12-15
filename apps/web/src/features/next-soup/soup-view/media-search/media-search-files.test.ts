import { describe, expect, it } from 'vitest';
import {
  clockLabel,
  isMediaSearchText,
  matchedQuewdFile,
  matchSeconds,
  urlAtSeconds,
} from './media-search-files';

const video = {
  fileId: 'cm1',
  name: 'dog-walk.mp4',
  mime: 'video/mp4',
  size: 99,
  score: 0.3,
  segments: [{ startMs: 12000, endMs: 16000, similarity: 0.3 }],
};

describe('media search text', () => {
  it('asks only for plain words', () => {
    expect(isMediaSearchText('red car')).toBe(true);
    expect(isMediaSearchText('a')).toBe(false);
    expect(isMediaSearchText('type:pdf car')).toBe(false);
    expect(isMediaSearchText('car -red')).toBe(false);
    expect(isMediaSearchText('"red car"')).toBe(false);
    expect(isMediaSearchText('   ')).toBe(false);
  });
});

describe('a matched file', () => {
  it('becomes the drive file the thumbnail draws', () => {
    expect(matchedQuewdFile(video)).toEqual({
      id: 'cm1',
      name: 'dog-walk.mp4',
      type: 'video',
      mime: 'video/mp4',
      size: 99,
    });
  });
  it('shows the matching second of a video and none for an image', () => {
    expect(matchSeconds(video)).toBe(12);
    expect(
      matchSeconds({
        ...video,
        mime: 'image/jpeg',
        segments: [{ startMs: 0, endMs: 0, similarity: 0.3 }],
      })
    ).toBeUndefined();
  });
  it('labels time as a clock and opens a video at it', () => {
    expect(clockLabel(12)).toBe('0:12');
    expect(clockLabel(754)).toBe('12:34');
    expect(clockLabel(3725)).toBe('1:02:05');
    expect(urlAtSeconds('https://x/y?sig=1', 12)).toBe(
      'https://x/y?sig=1#t=12'
    );
    expect(urlAtSeconds('https://x/y?sig=1', undefined)).toBe(
      'https://x/y?sig=1'
    );
  });
});
