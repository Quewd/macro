import { isDesktopPlatform, isTauri } from '@core/util/platform';
import { invoke } from '@tauri-apps/api/core';

/** The rate the on-device model takes. */
const SAMPLE_RATE = 16_000;

interface LocalDictationStatus {
  readiness: 'unsupported' | 'needsModel' | 'ready';
}

/** Mono 16 kHz samples of a recording, as the on-device model wants them. */
export async function decodeToMono16k(audio: Blob): Promise<Float32Array> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await audio.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frames, SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  } finally {
    void context.close();
  }
}

/** Whether this build can transcribe on the device. Asked once, then cached. */
let support: Promise<boolean> | undefined;
export function localDictationSupported(): Promise<boolean> {
  support ??=
    isTauri() && isDesktopPlatform()
      ? invoke<LocalDictationStatus>('local_dictation_status').then(
          (status) => status.readiness !== 'unsupported',
          () => false // a native build from before on-device dictation
        )
      : Promise.resolve(false);
  return support;
}

/**
 * Transcribe on this machine. Returns undefined whenever it cannot (web,
 * phone, an older desktop build, language the model lacks, or any failure), so
 * the caller falls back to cloud dictation and the speaker is never stranded.
 */
export async function transcribeLocally(
  audio: Blob,
  language: string,
  signal: AbortSignal
): Promise<string | undefined> {
  if (!language.toLowerCase().startsWith('en')) return;
  if (!(await localDictationSupported())) return;
  try {
    const pcm = await decodeToMono16k(audio);
    signal.throwIfAborted();
    const text = await invoke<string>(
      'local_dictation_transcribe',
      new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength),
      {
        headers: { 'content-type': 'application/octet-stream' },
      }
    );
    signal.throwIfAborted();
    return text;
  } catch (error) {
    if (signal.aborted) throw error;
    return;
  }
}
