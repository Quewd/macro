import { runYapToEnd, type YapCache, type YapModelCalls } from '../core/engine';
import type { YapStyle } from '../core/prompts';
import type { VoiceMode } from '../mode';

export interface ProcessedTranscript {
  /** What goes into the composer. Always the speaker's words, never less. */
  text: string;
  /** The text was rewritten (false: raw transcript used). */
  rewritten: boolean;
  /** Words before and after, for the "Yapped 84 → 23 words" note. */
  wordsBefore: number;
  wordsAfter: number;
  /** Why the raw transcript was kept instead, when it was. */
  fallback?: 'failed' | 'timeout' | 'lost-facts' | 'not-shorter';
}

/**
 * Up to three model calls can chain; the speaker never waits longer than this.
 * Measured live: the free plan's model (Gemini 4 Hydrogen) answers in about
 * 11 s, Haiku in about 1-2 s, so a shorter limit sent every free-plan dictation
 * back to the raw words.
 */
const REWRITE_TIMEOUT_MS = 15_000;
/** Assist writes a longer prompt (21 s measured on the free plan's model). */
const ASSIST_TIMEOUT_MS = 30_000;

const words = (text: string) => text.split(/\s+/u).filter(Boolean).length;

/**
 * Run a transcript through the chosen mode. The raw transcript is the floor:
 * any failure, or a rewrite that still lacks a source fact after the repair
 * retry, keeps the speaker's own words, so speech is never lost or distorted.
 */
export async function processTranscript(options: {
  mode: VoiceMode;
  text: string;
  skills?: string[];
  /** Words and names to spell exactly as listed. */
  dictionary?: string[];
  /** Tone and translation; a translation is a rewrite even in Plain. */
  style?: YapStyle;
  calls: YapModelCalls;
  signal?: AbortSignal;
  cache?: YapCache;
  /** The whole rewrite, retries included, gives up after this long. */
  timeoutMs?: number;
}): Promise<ProcessedTranscript> {
  const raw = options.text.trim();
  const base = {
    text: raw,
    rewritten: false,
    wordsBefore: words(raw),
    wordsAfter: words(raw),
  };
  const translating = !!options.style?.translateTo && options.mode !== 'assist';
  if ((options.mode === 'plain' && !translating) || !raw)
    return { ...base, text: options.text };
  const limit = new AbortController();
  const abort = () => limit.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(
    () => limit.abort(new Error('timeout')),
    options.timeoutMs ??
      (options.mode === 'assist' ? ASSIST_TIMEOUT_MS : REWRITE_TIMEOUT_MS)
  );
  const stopped = new Promise<never>((_, reject) =>
    limit.signal.addEventListener(
      'abort',
      () => reject(limit.signal.reason ?? new Error('aborted')),
      { once: true }
    )
  );
  stopped.catch(() => {});
  try {
    const result = await Promise.race([
      runYapToEnd(
        {
          mode: options.mode === 'assist' ? 'assist' : 'terse',
          text: raw,
          skills: options.skills,
          dictionary: options.dictionary,
          style: options.mode === 'assist' ? undefined : options.style,
        },
        options.calls,
        { signal: limit.signal, cache: options.cache }
      ),
      stopped,
    ]);
    if (result.missing.length) return { ...base, fallback: 'lost-facts' };
    if (result.model === 'none' && !translating)
      return { ...base, fallback: 'not-shorter' };
    return {
      text: result.text,
      rewritten: true,
      wordsBefore: base.wordsBefore,
      wordsAfter: words(result.text),
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return {
      ...base,
      fallback: limit.signal.aborted ? 'timeout' : 'failed',
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}
