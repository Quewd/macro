import type { YapStyle, YapTone } from '@app/features/yap/core/prompts';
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
import { recordDictation } from './history';
import { clearHoldToTalkTarget, setHoldToTalkTarget } from './hold-to-talk';
import { clearNotesOnDraftChange } from './primitives/clear-on-draft-change';
import { createRecordedDictation } from './primitives/create-recorded-dictation';
import {
  dictionaryText,
  snippetsText,
  spokenLanguage,
  TONES,
  translateTo,
  voiceTone,
} from './settings';
import {
  applyVocabulary,
  parseDictionary,
  parseSnippets,
  speechLanguage,
} from './vocabulary';

/** Append plain speech without reparsing or replacing the existing rich draft. */
export function createComposerDictation(
  editor: () => LexicalEditor,
  options: {
    /** Offer the mic on touch devices too (iQ's composers). */
    allowTouch?: boolean;
    /** What to do with the transcript; plain when omitted. */
    mode?: () => VoiceMode;
    /**
     * Assist writes a prompt for iQ, so only iQ's composers allow it. Elsewhere
     * (a DM, a channel) it falls back to Yap and never posts a prompt to people.
     */
    allowAssist?: boolean;
    /** Runs before recording starts, e.g. the AI-provider consent gate. */
    gate?: (run: () => void, cancel: () => void) => void;
    /** Skills iQ can use, named in the Assist prompt. */
    skills?: () => Promise<string[]> | string[];
    /** After the text is in the box (Assist can send it on). */
    onProcessed?: (result: ProcessedTranscript, mode: VoiceMode) => void;
  } = {}
) {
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
      const language = speechLanguage(spokenLanguage(), navigator.language);
      const heard =
        (await transcribeLocally(audio, language, signal)) ??
        (await transcribeAudio(audio, language, signal, trace));
      // The user's own words, before any model sees the text.
      const dictionary = parseDictionary(dictionaryText());
      const raw = applyVocabulary(heard, {
        dictionary,
        snippets: parseSnippets(snippetsText()),
      });
      const chosen = options.mode?.() ?? 'plain';
      const mode: VoiceMode =
        chosen === 'assist' && !options.allowAssist ? 'yap' : chosen;
      const tone = voiceTone();
      const style: YapStyle = {
        tone: TONES.some(([id]) => id === tone) ? (tone as YapTone) : undefined,
        translateTo: translateTo() || undefined,
      };
      if (mode === 'plain' && !style.translateTo) return raw;
      // Loaded on first use: the model client stays out of the composer's load path.
      const { yapModelCalls } = await import('@app/features/yap/core/models');
      const result = await processTranscript({
        mode,
        text: raw,
        dictionary,
        style,
        skills:
          mode === 'assist'
            ? await Promise.resolve(options.skills?.()).catch(() => [])
            : undefined,
        calls: yapModelCalls,
        signal,
      });
      lastProcessed = { result, mode };
      return result.text;
    },
    onConfirm: (text: string) => {
      const chosen = options.mode?.() ?? 'plain';
      recordDictation(
        text,
        chosen === 'assist' && !options.allowAssist ? 'yap' : chosen
      );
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
  // The hold-to-talk key records into the composer last focused. The editor
  // exists only once mounted, so the focus hook waits for it.
  onMount(() => {
    let unregister: (() => void) | undefined;
    try {
      unregister = editor().registerCommand(
        FOCUS_COMMAND,
        () => {
          setHoldToTalkTarget(gated);
          return false;
        },
        COMMAND_PRIORITY_LOW
      );
    } catch {
      // No editor to hook; the mic button still works.
    }
    onCleanup(() => {
      unregister?.();
      clearHoldToTalkTarget(gated);
    });
  });
  return clearNotesOnDraftChange(gated, editor);
}
