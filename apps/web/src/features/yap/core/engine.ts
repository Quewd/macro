import { missingFacts } from './guard';
import {
  yapRepairInstruction,
  yapSystemPrompt,
  yapUserPrompt,
} from './prompts';

/**
 * - `condense`: any selected text or message, faithful compression (job a).
 * - `terse`: the sender's own dictation, in their fewest-words style (job b).
 * - `notes`: cliff notes for a whole conversation (one line, bullets, since-you-were-away).
 */
export type YapMode = 'condense' | 'terse' | 'notes' | 'assist';

export interface YapModelParams {
  model: 'primary' | 'fallback';
  system: string;
  prompt: string;
  maxOutputTokens: number;
  abortSignal?: AbortSignal;
}

/** The model layer, injected so the flow is testable without a provider. */
export interface YapModelCalls {
  stream(params: YapModelParams): AsyncIterable<string>;
  generate(params: YapModelParams): Promise<string>;
}

export interface YapResult {
  text: string;
  original: string;
  /** Source facts the result still lacks after the repair retry (shown to the reader). */
  missing: string[];
  cached: boolean;
  model: 'primary' | 'fallback' | 'none';
}

export type YapEvent =
  | { type: 'delta'; text: string }
  | ({ type: 'done' } & YapResult);

interface CacheEntry {
  value: Omit<YapResult, 'cached'>;
  expires: number;
}

/** A small in-process LRU: the second tap on the same text is instant and free. */
export function createYapCache(maxEntries = 1000, ttlMs = 6 * 60 * 60 * 1000) {
  const entries = new Map<string, CacheEntry>();
  return {
    get(key: string) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires < Date.now()) {
        entries.delete(key);
        return undefined;
      }
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    set(key: string, value: Omit<YapResult, 'cached'>) {
      entries.delete(key);
      entries.set(key, { value, expires: Date.now() + ttlMs });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
  };
}
export type YapCache = ReturnType<typeof createYapCache>;
export const yapCache = createYapCache();

export function yapCacheKey(mode: YapMode, text: string, context = ''): string {
  return `${mode}\u0000${context}\u0000${text}`;
}

const compresses = (mode: YapMode) => mode === 'condense' || mode === 'terse';
const words = (text: string) => text.split(/\s+/u).filter(Boolean).length;

/**
 * One Yap: cache, then Haiku streamed, then the fidelity guard (Sonnet repair
 * retry when a fact was dropped), then the "not shorter means unchanged" rule.
 */
export async function* runYap(
  input: {
    mode: YapMode;
    text: string;
    previousNotes?: string;
    skills?: string[];
  },
  calls: YapModelCalls,
  options: {
    cache?: YapCache;
    signal?: AbortSignal;
    maxOutputTokens?: number;
  } = {}
): AsyncGenerator<YapEvent> {
  const cache = options.cache ?? yapCache;
  const key = yapCacheKey(input.mode, input.text, input.previousNotes);
  const hit = cache.get(key);
  if (hit) {
    yield { type: 'done', ...hit, cached: true };
    return;
  }
  const base = {
    system: yapSystemPrompt(input.mode),
    prompt: yapUserPrompt(input.text, input.previousNotes, input.skills),
    maxOutputTokens:
      options.maxOutputTokens ?? (input.mode === 'notes' ? 800 : 4000),
    abortSignal: options.signal,
  };

  let text = '';
  let model: YapResult['model'] = 'primary';
  try {
    for await (const chunk of calls.stream({ ...base, model: 'primary' })) {
      text += chunk;
      yield { type: 'delta', text: chunk };
    }
    if (!text.trim()) throw new Error('Empty Yap');
  } catch (error) {
    if (options.signal?.aborted) throw error;
    console.error('[yap] Haiku failed, using the fallback', error);
    text = await calls.generate({ ...base, model: 'fallback' });
    model = 'fallback';
  }
  text = text.trim();

  const guarded = input.mode !== 'notes';
  let missing = guarded ? missingFacts(input.text, text) : [];
  if (missing.length && model === 'primary') {
    try {
      const repaired = (
        await calls.generate({
          ...base,
          model: 'fallback',
          system:
            base.system +
            yapRepairInstruction(missing.map((fact) => fact.text)),
        })
      ).trim();
      const stillMissing = missingFacts(input.text, repaired);
      if (repaired && stillMissing.length < missing.length) {
        text = repaired;
        missing = stillMissing;
        model = 'fallback';
      }
    } catch (error) {
      console.error('[yap] repair retry failed', error);
    }
  }

  let result: Omit<YapResult, 'cached'> = {
    text,
    original: input.text,
    missing: missing.map((fact) => fact.text),
    model,
  };
  // Rewording without shortening is not compression: keep the source verbatim.
  if (compresses(input.mode) && words(text) >= words(input.text))
    result = {
      text: input.text,
      original: input.text,
      missing: [],
      model: 'none',
    };
  if (!result.missing.length) cache.set(key, result);
  yield { type: 'done', ...result, cached: false };
}

/** Runs a Yap to completion (the non-streaming callers). */
export async function runYapToEnd(
  ...args: Parameters<typeof runYap>
): Promise<YapResult> {
  for await (const event of runYap(...args))
    if (event.type === 'done') return event;
  throw new Error('Yap ended without a result');
}
