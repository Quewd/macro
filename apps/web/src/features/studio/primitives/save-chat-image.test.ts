import { err, ok } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioGeneration } from '../core/history';

const { saveChatImage, resetSavedChatImages } = await import(
  './save-chat-image'
);

const newestHistory = vi.fn();
const save = vi.fn();
const DEPS = { newestHistory, save };

const ROW: StudioGeneration = {
  id: 'gen-chat-1',
  tool: 'image',
  model: 'nano-banana',
  mediaType: 'image',
  prompt: 'A lighthouse at dusk',
  aspectRatio: '9:16',
  url: 'https://static.example.test/lighthouse.png',
  staticFileId: 'static-7',
  width: 768,
  height: 1365,
  documentId: null,
  createdAt: '2026-12-21T12:00:00Z',
};

const page = (rows: StudioGeneration[]) =>
  ok({ generations: rows, hasMore: false });

describe('saveChatImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSavedChatImages();
    save.mockImplementation(async (row: StudioGeneration) =>
      ok({ ...row, documentId: 'doc-1' })
    );
  });

  it('copies the chat image into Assets with Studio’s own save', async () => {
    newestHistory.mockResolvedValue(page([ROW]));
    const result = await saveChatImage(ROW.id, DEPS);
    expect(save).toHaveBeenCalledWith(ROW);
    expect(result._unsafeUnwrap()?.documentId).toBe('doc-1');
  });

  it('saves one image once, however often its card mounts', async () => {
    newestHistory.mockResolvedValue(page([ROW]));
    await Promise.all([
      saveChatImage(ROW.id, DEPS),
      saveChatImage(ROW.id, DEPS),
    ]);
    await saveChatImage(ROW.id, DEPS);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('leaves an image that is already in Assets alone', async () => {
    newestHistory.mockResolvedValue(page([{ ...ROW, documentId: 'doc-0' }]));
    await saveChatImage(ROW.id, DEPS);
    expect(save).not.toHaveBeenCalled();
  });

  it('only saves the person’s own row: an id not in their History saves nothing', async () => {
    // The server scopes History to the signed-in person, so another
    // person's row never appears here.
    newestHistory.mockResolvedValue(page([{ ...ROW, id: 'gen-mine' }]));
    const result = await saveChatImage('gen-someone-else', DEPS);
    expect(result.isErr()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('can try again after a failed save or an unanswered History read', async () => {
    newestHistory.mockResolvedValueOnce(err({ code: 'NETWORK' }));
    expect((await saveChatImage(ROW.id, DEPS)).isErr()).toBe(true);
    newestHistory.mockResolvedValue(page([ROW]));
    save.mockResolvedValueOnce(err({ kind: 'upload' }));
    expect((await saveChatImage(ROW.id, DEPS)).isErr()).toBe(true);
    expect((await saveChatImage(ROW.id, DEPS)).isOk()).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
