import type { AiConsentGate } from '@app/features/ai-consent/primitives/create-ai-consent-gate';
import { useAiConsentGate } from '@app/features/ai-consent/primitives/use-ai-consent-gate';
import type { VoiceMode } from '@app/features/yap/mode';
import type { ProcessedTranscript } from '@app/features/yap/primitives/process-transcript';
import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { Telemetry } from '@quewd/observability';
import type { LexicalEditor } from 'lexical';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  COMMAND_PRIORITY_LOW,
  FOCUS_COMMAND,
} from 'lexical';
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
  /**
   * Asks once before speech first goes to an AI provider; the mic and the wave
   * both wait for it. Render `<AiConsentDialog gate={dictation.consent} />`.
   */
  consent: AiConsentGate;
  /** The mode of the recording open now (or the last one). */
  mode: () => VoiceMode;
  /** Put a Yap's spoken words back in its place. */
  showOriginal(yap: string, original: string): void;
};

/**
 * Swap the text a Yap just added for the words as spoken. When the draft
 * still ends with the Yap, it is replaced; when it was edited since, the
 * original goes on a new line so nothing said is lost either way.
 */
export function replaceYapWithOriginal(
  editor: LexicalEditor,
  yap: string,
  original: string
) {
  editor.update(
    () => {
      const root = $getRoot();
      const last = root.getLastDescendant();
      if ($isTextNode(last) && last.getTextContent().endsWith(yap)) {
        const text = last.getTextContent();
        last.setTextContent(text.slice(0, text.length - yap.length) + original);
        last.selectEnd();
        return;
      }
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode(original));
      root.append(paragraph);
      paragraph.selectEnd();
    },
    { discrete: true }
  );
}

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
    /**
     * The AI-provider consent gate to share (iQ's composer gates sends with the
     * same one). Each composer gets its own when omitted; nothing records until
     * the account has agreed.
     */
    consent?: AiConsentGate;
    /** Skills iQ can use, named in the Assist prompt. */
    skills?: () => Promise<string[]> | string[];
    /** After the text is in the box (Assist can send it on). */
    onProcessed?: (result: ProcessedTranscript, mode: VoiceMode) => void;
  } = {}
): ComposerDictation {
  const consent = options.consent ?? useAiConsentGate();
  // The mode of the recording in progress, set by the button that started it.
  const [take, setTake] = createSignal<VoiceMode>('plain');
  let lastProcessed:
    | { result: ProcessedTranscript; mode: VoiceMode }
    | undefined;
  let lastOriginal = '';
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
      lastOriginal = done.original;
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
      if (!processed) return;
      if (processed.result.rewritten) {
        // Each toast keeps its own Yap, so a later one never answers for it.
        const original = lastOriginal;
        toast.success(
          t('dictation.yapped', {
            before: processed.result.wordsBefore,
            after: processed.result.wordsAfter,
          }),
          {
            duration: 8_000,
            actions: [
              {
                label: t('dictation.showOriginal'),
                onClick: () => controller.showOriginal(text, original),
              },
            ],
          }
        );
      } else if (processed.result.fallback) {
        toast.success(t('dictation.yapKeptRaw'));
      }
      options.onProcessed?.(processed.result, processed.mode);
    },
    onCancel: () => {
      lastProcessed = undefined;
      editor().focus();
    },
  });
  // The consent gate wraps the controller itself, so the mic, the wave and
  // the hold-to-talk key take the same path.
  const gated: typeof dictation = {
    ...dictation,
    start: () =>
      new Promise<void>((resolve) =>
        consent.guard(
          () => resolve(dictation.start()),
          () => resolve()
        )
      ),
  };
  const noted = clearNotesOnDraftChange(gated, editor);
  const controller: ComposerDictation = {
    ...noted,
    consent,
    mode: take,
    showOriginal: (yap, original) => {
      replaceYapWithOriginal(editor(), yap, original);
      editor().focus();
    },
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
