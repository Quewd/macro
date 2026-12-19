import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({ tauri: true, desktop: true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@core/util/platform', () => ({
  isTauri: () => platform.tauri,
  isDesktopPlatform: () => platform.desktop,
}));

const audio = new Blob(['x']);
const signal = () => new AbortController().signal;

async function load() {
  vi.resetModules();
  vi.doMock('./local-transcribe', async (original) => original());
  const mod = await import('./local-transcribe');
  vi.spyOn(mod, 'decodeToMono16k');
  return mod;
}

beforeEach(() => {
  invoke.mockReset();
  platform.tauri = true;
  platform.desktop = true;
  vi.stubGlobal('AudioContext', undefined);
});

describe('transcribeLocally', () => {
  it('never reaches the native side on web or phone', async () => {
    platform.tauri = false;
    const { transcribeLocally } = await load();
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('leaves languages the English model lacks to the cloud', async () => {
    const { transcribeLocally } = await load();
    expect(await transcribeLocally(audio, 'de-DE', signal())).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('falls back to the cloud on a build without the command', async () => {
    invoke.mockRejectedValue('Command local_dictation_status not found');
    const { transcribeLocally } = await load();
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
  });

  it('falls back to the cloud when this build says unsupported', async () => {
    invoke.mockResolvedValue({ readiness: 'unsupported' });
    const { transcribeLocally } = await load();
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
  });

  it('falls back to the cloud when decoding or the engine fails', async () => {
    invoke.mockResolvedValue({ readiness: 'ready' });
    const { transcribeLocally } = await load();
    // AudioContext is absent here, so decoding throws; the speaker is not stranded.
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
  });
});
