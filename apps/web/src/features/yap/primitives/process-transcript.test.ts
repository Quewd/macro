import { describe, expect, it, vi } from 'vitest';
import { createYapCache, type YapModelCalls } from '../core/engine';
import { processTranscript } from './process-transcript';

const SPOKEN =
  'Okay so um basically send Todd Anderson the 3 clips by Friday at 3 PM and do not add music.';

function calls(output: string | Error): YapModelCalls {
  const run = vi.fn(async () => {
    if (output instanceof Error) throw output;
    return output;
  });
  return {
    stream: vi.fn(async function* () {
      yield await run();
    }),
    generate: run,
  };
}

describe('processTranscript', () => {
  it('plain returns the transcript untouched and calls no model', async () => {
    const c = calls('x');
    const r = await processTranscript({
      mode: 'plain',
      text: SPOKEN,
      calls: c,
      cache: createYapCache(),
    });
    expect(r.text).toBe(SPOKEN);
    expect(c.generate).not.toHaveBeenCalled();
  });

  it('yap returns the shorter faithful rewrite', async () => {
    const short = 'Send Todd Anderson 3 clips by Friday, 3 PM. No music.';
    const r = await processTranscript({
      mode: 'yap',
      text: SPOKEN,
      calls: calls(short),
      cache: createYapCache(),
    });
    expect(r).toMatchObject({ text: short, rewritten: true });
    expect(r.wordsAfter).toBeLessThan(r.wordsBefore);
  });

  it('keeps the raw words when the rewrite loses a fact', async () => {
    const lossy = 'Send the clips by Friday. No music.';
    const r = await processTranscript({
      mode: 'yap',
      text: SPOKEN,
      calls: calls(lossy),
      cache: createYapCache(),
    });
    expect(r.text).toBe(SPOKEN.trim());
    expect(r.fallback).toBe('lost-facts');
  });

  it('keeps the raw words when the model fails', async () => {
    const r = await processTranscript({
      mode: 'assist',
      text: SPOKEN,
      calls: calls(new Error('503')),
      cache: createYapCache(),
    });
    expect(r.text).toBe(SPOKEN.trim());
    expect(r.fallback).toBe('failed');
  });

  it('assist keeps a structured prompt that is longer than the speech', async () => {
    const structured =
      'Goal: Send Todd Anderson the 3 clips by Friday, 3 PM.\nConstraints:\n- Do not add music.\nUse: premium-studio-video';
    const r = await processTranscript({
      mode: 'assist',
      text: SPOKEN,
      skills: ['premium-studio-video'],
      calls: calls(structured),
      cache: createYapCache(),
    });
    expect(r.text).toBe(structured);
    expect(r.rewritten).toBe(true);
  });

  it('gives up after the time limit and keeps the raw words', async () => {
    const hang: YapModelCalls = {
      stream: vi.fn(async function* () {
        await new Promise(() => {});
        yield '';
      }),
      generate: vi.fn(() => new Promise<string>(() => {})),
    };
    const r = await processTranscript({
      mode: 'yap',
      text: SPOKEN,
      calls: hang,
      cache: createYapCache(),
      timeoutMs: 20,
    });
    expect(r.text).toBe(SPOKEN.trim());
    expect(r.fallback).toBe('timeout');
  });

  it('does not cache dictation, so private speech is not kept', async () => {
    const cache = createYapCache();
    await processTranscript({
      mode: 'yap',
      text: SPOKEN,
      calls: calls('Send Todd Anderson 3 clips by Friday, 3 PM. No music.'),
      cache,
    });
    const again = calls(
      'Send Todd Anderson 3 clips by Friday, 3 PM. No music.'
    );
    await processTranscript({ mode: 'yap', text: SPOKEN, calls: again, cache });
    expect(again.generate).toHaveBeenCalled();
  });
});
