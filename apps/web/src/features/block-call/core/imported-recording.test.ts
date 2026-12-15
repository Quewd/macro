import { describe, expect, it, vi } from 'vitest';
import {
  importedRecordingFileId,
  resolveImportedRecording,
} from './imported-recording';

const record = (over: Record<string, unknown> = {}) =>
  ({
    recordingUrl: null,
    recordingParts: [],
    source: { provider: 'macro', fileId: 'file-1' },
    ...over,
  }) as Parameters<typeof importedRecordingFileId>[0];

const ok = (url: string) => ({
  isOk: () => true,
  value: { url },
});
const failed = () => ({ isOk: () => false, error: new Error('403') });

describe('importedRecordingFileId', () => {
  it('names the file of an imported call with no recording of its own', () => {
    expect(importedRecordingFileId(record())).toBe('file-1');
  });
  it('is undefined for native calls, Granola imports and calls that already play', () => {
    expect(importedRecordingFileId(record({ source: null }))).toBeUndefined();
    expect(
      importedRecordingFileId(record({ source: { provider: 'granola' } }))
    ).toBeUndefined();
    expect(
      importedRecordingFileId(record({ recordingUrl: 'https://x/a.mp4' }))
    ).toBeUndefined();
  });
});

describe('resolveImportedRecording', () => {
  it('returns the signed url', async () => {
    const fetchUrl = vi.fn().mockResolvedValue(ok('https://signed/a'));
    await expect(resolveImportedRecording('file-1', fetchUrl)).resolves.toEqual(
      {
        status: 'ready',
        url: 'https://signed/a',
      }
    );
  });

  // MUST NOT BREAK: someone who can see the call but does not own the file link gets no
  // playable url and a plain "unavailable" state, never a thrown error.
  it('says unavailable, not an error, when the viewer does not own the file link', async () => {
    const fetchUrl = vi.fn().mockResolvedValue(failed());
    await expect(resolveImportedRecording('file-1', fetchUrl)).resolves.toEqual(
      {
        status: 'unavailable',
      }
    );
    expect(fetchUrl).toHaveBeenCalledTimes(1);
  });

  it('says unavailable when the request itself throws', async () => {
    const fetchUrl = vi.fn().mockRejectedValue(new Error('network'));
    await expect(resolveImportedRecording('file-1', fetchUrl)).resolves.toEqual(
      {
        status: 'unavailable',
      }
    );
  });
});
