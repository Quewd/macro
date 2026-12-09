import { describe, expect, it } from 'vitest';
import { formatSize, soundFileUrl, soundsUrl } from './sounds-api';

const BASE = 'http://127.0.0.1:8761';

describe('sounds-api', () => {
  it('builds a search url with only the filters given', () => {
    expect(soundsUrl({ q: '  whoosh ' }, BASE)).toBe(`${BASE}/sounds?q=whoosh&limit=100`);
    expect(soundsUrl({ q: '', library: 'Premium SFX', folder: '04_Transitions', offset: 100 }, BASE)).toBe(
      `${BASE}/sounds?library=Premium+SFX&folder=04_Transitions&limit=100&offset=100`
    );
  });
  it('points a sound at the original file by id', () => {
    expect(soundFileUrl(289, BASE)).toBe(`${BASE}/file/289`);
  });
  it('formats sizes', () => {
    expect(formatSize(null)).toBe('');
    expect(formatSize(500)).toBe('1 KB');
    expect(formatSize(1590898)).toBe('1.5 MB');
  });
});
