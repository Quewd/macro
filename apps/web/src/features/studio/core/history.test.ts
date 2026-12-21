import { describe, expect, it } from 'vitest';
import {
  generateFailureFor,
  generationFileName,
  HISTORY_PAGE_SCHEMA,
  nextHistoryCursor,
  type StudioGeneration,
  serverAspect,
  tileAspect,
} from './history';

const row = (overrides: Partial<StudioGeneration> = {}): StudioGeneration => ({
  id: '0193f0a0-0000-7000-8000-00000000abcd',
  tool: 'image',
  model: 'nano-banana',
  mediaType: 'image',
  prompt: 'A red fox in fresh snow, golden hour!',
  aspectRatio: '3:4',
  url: 'https://static.example.test/fox.png',
  staticFileId: '0193f0a0-0000-7000-8000-000000000001',
  width: 768,
  height: 1024,
  documentId: null,
  createdAt: '2026-12-21T17:00:00Z',
  ...overrides,
});

describe('History paging', () => {
  it('continues after the last row only when the server has more', () => {
    const last = row({ id: 'last', createdAt: '2026-12-20T00:00:00Z' });
    expect(
      nextHistoryCursor({ generations: [row(), last], hasMore: true })
    ).toEqual({
      createdAt: last.createdAt,
      id: 'last',
    });
    expect(nextHistoryCursor({ generations: [row()], hasMore: false })).toBe(
      undefined
    );
  });

  it('reads the server page shape', () => {
    const page = HISTORY_PAGE_SCHEMA.parse({
      generations: [{ ...row(), aspectRatio: null, documentId: undefined }],
      hasMore: false,
    });
    expect(page.generations[0]?.prompt).toContain('fox');
  });
});

describe('composer and tiles', () => {
  it('names each shape as the server does', () => {
    expect(serverAspect('1:1')).toBe('square');
    expect(serverAspect('4:3')).toBe('landscape');
    expect(serverAspect('3:4')).toBe('portrait');
    expect(serverAspect('16:9')).toBe('widescreen');
    expect(serverAspect('9:16')).toBe('tall');
  });

  it('shapes a tile by its pixels, then its asked shape', () => {
    expect(tileAspect(row())).toBe('768 / 1024');
    expect(tileAspect(row({ width: null, height: null }))).toBe('3 / 4');
    expect(tileAspect(row({ width: null, aspectRatio: null }))).toBe('1 / 1');
  });

  it('words each failure status', () => {
    expect(generateFailureFor(402)).toBe('allowance');
    expect(generateFailureFor(422)).toBe('refused');
    expect(generateFailureFor(503)).toBe('unavailable');
    expect(generateFailureFor(400)).toBe('badRequest');
    expect(generateFailureFor(502)).toBe('generic');
  });

  it('names files from the prompt', () => {
    expect(generationFileName(row())).toBe(
      'a-red-fox-in-fresh-snow-00abcd.png'
    );
    expect(generationFileName(row({ prompt: '!!!', mediaType: 'video' }))).toBe(
      'studio-00abcd.mp4'
    );
  });
});
