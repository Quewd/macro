import { isDesktopPlatform, isTauri } from '@core/util/platform';
import { Telemetry } from '@macro-inc/observability';
import { invoke } from '@tauri-apps/api/core';
import { AudioRecorder, audioRecorder } from './browser/audio-recorder';
import type { DictationController } from './core/types';
import { recordDictation } from './history';
import { createRecordedDictation } from './primitives/create-recorded-dictation';
import { transcribeVoice } from './voice-transcribe';

/** Why a paste into another app did not happen, for the one-line notice. */
export type PasteFailure = 'permission' | 'clipboard-not-text' | 'other';

export function pasteFailureKind(error: unknown): PasteFailure {
  const text = String(error);
  if (text.includes('permission')) return 'permission';
  if (text.includes('clipboard-not-text')) return 'clipboard-not-text';
  return 'other';
}

/** Turn dictating into other apps on or off; true when macOS allows it. */
export async function setPasteMode(enabled: boolean): Promise<boolean> {
  if (!isTauri() || !isDesktopPlatform()) return false;
  return await invoke<boolean>('paste_mode_set', { enabled });
}

/**
 * A dictation with no composer: the hold-to-talk key records, and the words are
 * pasted into the focused field of the app in front. Plain speech, in the
 * user's dictionary, tone and translation; never Assist.
 */
export function createGlobalDictation(
  onPasteFailed: (kind: PasteFailure) => void
): DictationController {
  return createRecordedDictation({
    supported: isTauri() && isDesktopPlatform() && AudioRecorder.isSupported(),
    startTrace: () => Telemetry.span('dictation.session'),
    createRecorder: (callbacks) => audioRecorder.createSession(callbacks),
    transcribe: async (audio, signal, trace) =>
      (await transcribeVoice(audio, signal, trace, { mode: () => 'plain' }))
        .text,
    onConfirm: (text) => {
      recordDictation(text, 'plain');
      invoke('paste_text_into_focused_app', { text }).catch((error) =>
        onPasteFailed(pasteFailureKind(error))
      );
    },
  });
}
