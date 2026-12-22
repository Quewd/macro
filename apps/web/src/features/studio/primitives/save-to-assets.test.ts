import { err, ok } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioGeneration } from '../core/history';

const studio = vi.hoisted(() => ({ saveToAssets: vi.fn() }));
vi.mock('../queries/client', () => ({
  studioClient: { saveToAssets: studio.saveToAssets },
}));

const { saveToAssets } = await import('./save-to-assets');

const GENERATION: StudioGeneration = {
  id: 'gen-1',
  tool: 'image',
  model: 'nano-banana',
  mediaType: 'image',
  prompt: 'A paper boat on a still lake',
  aspectRatio: '1:1',
  url: 'https://static.example.test/boat.png',
  staticFileId: 'static-1',
  width: 1024,
  height: 1024,
  documentId: null,
  createdAt: '2026-12-21T12:00:00Z',
};

describe('saveToAssets', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks the server to file the image and returns the linked row', async () => {
    studio.saveToAssets.mockResolvedValue(
      ok({ ...GENERATION, documentId: 'doc-1' })
    );
    const result = await saveToAssets(GENERATION);
    expect(studio.saveToAssets).toHaveBeenCalledWith('gen-1');
    expect(result._unsafeUnwrap().documentId).toBe('doc-1');
  });

  it('leaves an image already in Assets alone', async () => {
    const saved = { ...GENERATION, documentId: 'doc-1' };
    expect((await saveToAssets(saved))._unsafeUnwrap()).toBe(saved);
    expect(studio.saveToAssets).not.toHaveBeenCalled();
  });

  it('reports a failed save', async () => {
    studio.saveToAssets.mockResolvedValue(err([{ code: 'HTTP_503' }]));
    expect((await saveToAssets(GENERATION))._unsafeUnwrapErr()).toEqual({
      kind: 'save',
    });
  });
});
