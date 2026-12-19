import type { VoiceMode } from '@app/features/yap/mode';
import {
  type ProcessedTranscript,
  processTranscript,
} from '@app/features/yap/primitives/process-transcript';
import { Telemetry } from '@macro-inc/observability';
import { transcribeAudio } from '@queries/dictation/transcribe';
import type { LexicalEditor } from 'lexical';
import { $getRoot, COMMAND_PRIORITY_LOW, FOCUS_COMMAND } from 'lexical';
import { onCleanup, onMount } from 'solid-js';
import { isDictationAvailable } from './availability';
import { AudioRecorder, audioRecorder } from './browser/audio-recorder';
import { transcribeLocally } from './browser/local-transcribe';
import { clearHoldToTalkTarget, setHoldToTalkTarget } from './hold-to-talk';
import { clearNotesOnDraftChange } from './primitives/clear-on-draft-change';
import { createRecordedDictation } from './primitives/create-recorded-dictation';

/** Append plain speech without reparsing or replacing the existing rich draft. */
export function createComposerDictation(
  editor: () => LexicalEditor,
  options: {
    /** Offer the mic on touch devices too (iQ's composers). */
    allowTouch?: boolean;
    /** What to do with the transcript; plain when omitted. */
    mode?: () => VoiceMode;
    /** Skills iQ can use, named in the Assist prompt. */
    skills?: () => Promise<string[]> | string[];
    /** After the text is in the box (Assist can send it on). */
    onProcessed?: (result: ProcessedTranscript, mode: VoiceMode) => void;
  } = {}
) {
  const language = navigator.language || 'en-US';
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
      const raw =
        (await transcribeLocally(audio, language, signal)) ??
        (await transcribeAudio(audio, language, signal, trace));
      const mode = options.mode?.() ?? 'plain';
      if (mode === 'plain') return raw;
      // Loaded on first use: the model client stays out of the composer's load path.
      const { yapModelCalls } = await import('@app/features/yap/core/models');
      const result = await processTranscript({
        mode,
        text: raw,
        skills: mode === 'assist' ? await options.skills?.() : undefined,
        calls: yapModelCalls,
        signal,
      });
      lastProcessed = { result, mode };
      return result.text;
    },
    onConfirm: (text: string) => {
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
    onCancel: () => editor().focus(),
  });
  // The hold-to-talk key records into the composer last focused. The editor
  // exists only once mounted, so the focus hook waits for it.
  onMount(() => {
    let unregister: (() => void) | undefined;
    try {
      unregister = editor().registerCommand(
        FOCUS_COMMAND,
        () => {
          setHoldToTalkTarget(dictation);
          return false;
        },
        COMMAND_PRIORITY_LOW
      );
    } catch {
      // No editor to hook; the mic button still works.
    }
    onCleanup(() => {
      unregister?.();
      clearHoldToTalkTarget(dictation);
    });
  });
  return clearNotesOnDraftChange(dictation, editor);
}
