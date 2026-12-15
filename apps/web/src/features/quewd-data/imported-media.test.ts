import { expect, it } from 'vitest';
import {
  groupQuewdMedia,
  MAX_IMAGE_THUMBNAIL_BYTES,
  quewdFileAlbum,
  quewdFileThumbnailKind,
} from './imported-media';
import type { QuewdFile } from './model';

const f = (name: string, over: Partial<QuewdFile> = {}): QuewdFile => ({
  id: name,
  name,
  type: 'document',
  size: 10,
  ...over,
});

it('sorts imported files into albums by extension, then mime', () => {
  expect(quewdFileAlbum(f('a.jpg'))).toBe('images');
  expect(quewdFileAlbum(f('a.MOV'))).toBe('videos');
  expect(quewdFileAlbum(f('a.wav'))).toBe('audio');
  expect(quewdFileAlbum(f('a.txt'))).toBe('text');
  expect(quewdFileAlbum(f('blob', { mime: 'image/png' }))).toBe('images');
  expect(quewdFileAlbum(f('a.pdf'))).toBeUndefined();
});

it('counts every file once and orders by name', () => {
  const g = groupQuewdMedia([f('b.png'), f('a.png'), f('c.mp4'), f('d.pdf')]);
  expect(g.images.map((x) => x.name)).toEqual(['a.png', 'b.png']);
  expect(g.videos).toHaveLength(1);
  expect(
    g.images.length + g.videos.length + g.audio.length + g.text.length
  ).toBe(3);
});

it('keeps the icon for an image over 8 MB but still frames a large video', () => {
  const big = MAX_IMAGE_THUMBNAIL_BYTES + 1;
  expect(quewdFileThumbnailKind(f('a.png', { size: big }))).toBeUndefined();
  expect(quewdFileThumbnailKind(f('a.png', { size: 5 }))).toBe('image');
  expect(quewdFileThumbnailKind(f('a.mp4', { size: big }))).toBe('video');
});
