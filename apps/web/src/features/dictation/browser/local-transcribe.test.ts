import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({ tauri: true, desktop: true }));
const settings = vi.hoisted(() => ({ on: true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@core/util/platform', () => ({
  isTauri: () => platform.tauri,
  isDesktopPlatform: () => platform.desktop,
}));
vi.mock('../settings', () => ({ onDeviceDictation: () => settings.on }));

import { transcribeLocally } from './local-transcribe';

const audio = new Blob(['x']);
const signal = () => new AbortController().signal;

beforeEach(() => {
  invoke.mockReset();
  platform.tauri = true;
  platform.desktop = true;
  settings.on = true;
  vi.stubGlobal('AudioContext', undefined);
});

describe('transcribeLocally', () => {
  it('never reaches the native side on web or phone', async () => {
    platform.tauri = false;
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('stays in the cloud until the user turns it on', async () => {
    settings.on = false;
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('sends non-English speech to the cloud', async () => {
    expect(await transcribeLocally(audio, 'de-DE', signal())).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('uses the cloud while the model is not downloaded or on an older build', async () => {
    invoke.mockResolvedValue({ readiness: 'needsModel' });
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
    invoke.mockRejectedValue('Command local_dictation_status not found');
    expect(await transcribeLocally(audio, 'en-US', signal())).toBeUndefined();
  });

  it('never silently falls back to the cloud once it is in use', async () => {
    invoke.mockResolvedValue({ readiness: 'ready' });
    // AudioContext is absent here, so decoding fails: the speaker sees an error.
    await expect(transcribeLocally(audio, 'en-US', signal())).rejects.toThrow();
  });
});
