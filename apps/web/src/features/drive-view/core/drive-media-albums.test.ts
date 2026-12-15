import { describe, expect, it } from 'vitest';
import { driveMediaAlbum } from './drive-media-albums';

const e = (fileType?: string, subType?: string, type = 'document') =>
  ({
    type,
    fileType,
    subType: subType ? { type: subType } : undefined,
  }) as never;

describe('driveMediaAlbum', () => {
  it('sorts media into its album by extension, ignoring case', () => {
    expect(driveMediaAlbum(e('png'))).toBe('images');
    expect(driveMediaAlbum(e('JPG'))).toBe('images');
    expect(driveMediaAlbum(e('mp4'))).toBe('videos');
    expect(driveMediaAlbum(e('MOV'))).toBe('videos');
    expect(driveMediaAlbum(e('mp3'))).toBe('audio');
    expect(driveMediaAlbum(e('WAV'))).toBe('audio');
    expect(driveMediaAlbum(e('txt'))).toBe('text');
    expect(driveMediaAlbum(e('md'))).toBe('text');
    expect(driveMediaAlbum(e('markdown'))).toBe('text');
  });

  it('puts documents, untyped files and non-documents in no album', () => {
    for (const ext of ['pdf', 'docx', 'rtf', 'csv', 'ts', undefined, ''])
      expect(driveMediaAlbum(e(ext)), String(ext)).toBeUndefined();
    expect(driveMediaAlbum(e('mp3', undefined, 'project'))).toBeUndefined();
  });

  it('keeps tasks, snippets and skills out of Text', () => {
    for (const sub of ['task', 'snippet', 'skill'])
      expect(driveMediaAlbum(e('md', sub)), sub).toBeUndefined();
  });
});
