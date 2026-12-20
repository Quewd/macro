import type { VoiceMode } from '@app/features/yap/mode';
import type { ProcessedTranscript } from '@app/features/yap/primitives/process-transcript';
import { Telemetry } from '@quewd/observability';
import type { LexicalEditor } from 'lexical';
import { $getRoot, COMMAND_PRIORITY_LOW, FOCUS_COMMAND } from 'lexical';
import { createSignal, onCleanup, onMount } from 'solid-js';
import { isDictationAvailable } from './availability';
import { AudioRecorder, audioRecorder } from './browser/audio-recorder';
import type { DictationController } from './core/types';
import { recordDictation } from './history';
import { clearHoldToTalkTarget, setHoldToTalkTarget } from './hold-to-talk';
import { clearNotesOnDraftChange } from './primitives/clear-on-draft-change';
import { createRecordedDictation } from './primitives/create-recorded-dictation';
import { transcribeVoice } from './voice-transcribe';

/** A composer's dictation: the mic dictates words, the wave button Yaps them. */
export type ComposerDictation = DictationController & {
  /** Record, then Yap what was said into the box. */
  startYap(): Promise<void>;
};

/**
 * Append speech without reparsing or replacing the existing rich draft. The
 * mic (`start`, and the hold-to-talk key) puts in the words as spoken; the
 * wave button (`startYap`) puts in their Yap. Each tap fixes its own mode, so
 * there is no Plain / Yap switch to set.
 */
export function createComposerDictation(
  editor: () => LexicalEditor,
  options: {
    /** Offer the mic on touch devices too (iQ's composers). */
    allowTouch?: boolean;
    /** Runs before recording starts, e.g. the AI-provider consent gate. */
    gate?: (run: () => void, cancel: () => void) => void;
    /** Skills iQ can use, named in the Assist prompt. */
    skills?: () => Promise<string[]> | string[];
    /** After the text is in the box (Assist can send it on). */
    onProcessed?: (result: ProcessedTranscript, mode: VoiceMode) => void;
  } = {}
): ComposerDictation {
  // The mode of the recording in progress, set by the button that started it.
  const [take, setTake] = createSignal<VoiceMode>('plain');
  let lastProcessed:
    | { result: ProcessedTranscript; mode: VoiceMode }
    | undefined;
  const dictation = createRecordedDictation({
    // Off means the recorder is never created: no microphone prompt, no audio
    // in memory, and no transcription request.
    supported:
      isDictationAvailable({ allowTouch: options.allowTouch }) &&
      AudioRecorder.isSupported(),
    startTrace: () => Telemetry.span('dictation.session'),
    createRecorder: (callbacks) => audioRecorder.createSession(callbacks),
    transcribe: async (audio, signal, trace) => {
      lastProcessed = undefined;
      const done = await transcribeVoice(audio, signal, trace, {
        mode: take,
        skills: options.skills,
      });
      lastProcessed = done.processed;
      return done.text;
    },
    onConfirm: (text: string) => {
      recordDictation(text, take());
      editor().update(
        () => {
          const root = $getRoot();
          const existing = root.getTextContent();
          root
            .selectEnd()
            .insertText(
              `${existing && !/\s$/.test(existing) ? ' ' : ''}${text}`
            );
        },
        { discrete: true }
      );
      editor().focus();
      const processed = lastProcessed;
      lastProcessed = undefined;
      if (processed) options.onProcessed?.(processed.result, processed.mode);
    },
    onCancel: () => {
      lastProcessed = undefined;
      editor().focus();
    },
  });
  // The consent gate (and any other) wraps the controller itself, so the mic
  // button and the hold-to-talk key take the same path.
  const gated: typeof dictation = options.gate
    ? {
        ...dictation,
        start: () =>
          new Promise<void>((resolve) =>
            options.gate?.(
              () => resolve(dictation.start()),
              () => resolve()
            )
          ),
      }
    : dictation;
  const noted = clearNotesOnDraftChange(gated, editor);
  const controller: ComposerDictation = {
    ...noted,
    // A tap while a recording is open changes nothing, so it keeps its mode.
    start: () => {
      if (noted.phase() === 'idle') setTake('plain');
      return noted.start();
    },
    startYap: () => {
      if (noted.phase() === 'idle') setTake('yap');
      return noted.start();
    },
  };
  // The hold-to-talk key records into the composer last focused. The editor
  // exists only once mounted, so the focus hook waits for it.
  onMount(() => {
    let unregister: (() => void) | undefined;
    try {
      unregister = editor().registerCommand(
        FOCUS_COMMAND,
        () => {
          setHoldToTalkTarget(controller);
          return false;
        },
        COMMAND_PRIORITY_LOW
      );
    } catch {
      // No editor to hook; the mic button still works.
    }
    onCleanup(() => {
      unregister?.();
      clearHoldToTalkTarget(controller);
    });
  });
  return controller;
}
