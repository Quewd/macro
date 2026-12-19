import { isDesktopPlatform, isTauri } from '@core/util/platform';
import { invoke } from '@tauri-apps/api/core';
import { onDeviceDictation } from '../settings';

/** The rate the on-device model takes. */
const SAMPLE_RATE = 16_000;

export type LocalReadiness = 'unsupported' | 'needsModel' | 'ready';

interface LocalDictationStatus {
  readiness: LocalReadiness;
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

/** What this build can do on the device. Asked fresh: the model may have finished. */
export async function localReadiness(): Promise<LocalReadiness> {
  if (!isTauri() || !isDesktopPlatform()) return 'unsupported';
  try {
    return (await invoke<LocalDictationStatus>('local_dictation_status'))
      .readiness;
  } catch {
    return 'unsupported'; // a native build from before on-device dictation
  }
}

/** Download the model (progress arrives as `local-dictation-download` events). */
export function prepareLocalModel(): Promise<void> {
  return invoke<void>('local_dictation_prepare');
}

/** Speech the English-only model can read. Anything else goes to the cloud. */
export const isEnglish = (language: string) =>
  language.toLowerCase().startsWith('en');

/**
 * Transcribe on this machine. Returns undefined, and the caller uses cloud
 * dictation, only when on-device dictation is off, not downloaded yet, or the
 * language is not English. Once it IS in use, a failure is an error the speaker
 * sees (the recording is kept to retry), never a silent upload of their audio.
 */
export async function transcribeLocally(
  audio: Blob,
  language: string,
  signal: AbortSignal
): Promise<string | undefined> {
  if (!onDeviceDictation() || !isEnglish(language)) return;
  if ((await localReadiness()) !== 'ready') return;
  const pcm = await decodeToMono16k(audio);
  signal.throwIfAborted();
  const text = await invoke<string>(
    'local_dictation_transcribe',
    new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength),
    { headers: { 'content-type': 'application/octet-stream' } }
  );
  signal.throwIfAborted();
  return text;
}
