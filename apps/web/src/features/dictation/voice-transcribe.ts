import type { YapStyle, YapTone } from '@app/features/yap/core/prompts';
import type { VoiceMode } from '@app/features/yap/mode';
import {
  type ProcessedTranscript,
  processTranscript,
} from '@app/features/yap/primitives/process-transcript';
import { transcribeAudio } from '@queries/dictation/transcribe';
import { transcribeLocally } from './browser/local-transcribe';
import type { TranscribeAudio } from './core/recording';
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

export type VoiceTranscribeOptions = {
  /** What to do with the transcript; plain when omitted. */
  mode?: () => VoiceMode;
  /** Assist writes a prompt for iQ; elsewhere it falls back to Yap. */
  allowAssist?: boolean;
  /** Skills iQ can use, named in the Assist prompt. */
  skills?: () => Promise<string[]> | string[];
};

/**
 * Speech to the text the user wants: transcribe (on this machine when set up,
 * else in the cloud), apply their dictionary and snippets, then plain, Yap or
 * Assist per the mode, in their tone and translation.
 */
export async function transcribeVoice(
  audio: Blob,
  signal: AbortSignal,
  trace: Parameters<TranscribeAudio>[2],
  options: VoiceTranscribeOptions
): Promise<{
  text: string;
  /** The words as heard (dictionary and snippets applied), before any Yap. */
  original: string;
  processed?: { result: ProcessedTranscript; mode: VoiceMode };
}> {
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
  if (mode === 'plain' && !style.translateTo)
    return { text: raw, original: raw };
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
  return { text: result.text, original: raw, processed: { result, mode } };
}
