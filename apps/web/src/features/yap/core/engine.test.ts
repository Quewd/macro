import { describe, expect, it, vi } from 'vitest';

import {
  createYapCache,
  runYap,
  type YapEvent,
  type YapModelCalls,
  yapCacheKey,
} from './engine';
import { YAP_FALLBACK_MODEL, YAP_PRIMARY_MODEL } from './models';

async function collect(events: AsyncIterable<YapEvent>) {
  const out: YapEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

function calls(options: {
  stream?: string[] | Error;
  generate?: string[];
}): YapModelCalls & {
  stream: ReturnType<typeof vi.fn>;
  generate: ReturnType<typeof vi.fn>;
} {
  const generated = [...(options.generate ?? [])];
  return {
    stream: vi.fn(async function* () {
      if (options.stream instanceof Error) throw options.stream;
      for (const chunk of options.stream ?? []) yield chunk;
    }),
    generate: vi.fn(async () => {
      const next = generated.shift();
      if (next === undefined) throw new Error('no more');
      return next;
    }),
  };
}

const SOURCE =
  'Hey so basically I wanted to let you know that Todd needs the 3 revised clips by Friday at 3 PM, okay?';

describe('Yap models', () => {
  it('runs on Haiku 5.5 first and Sonnet 5.5 as the fallback', () => {
    expect(YAP_PRIMARY_MODEL).toBe('claude-haiku-4-5');
    expect(YAP_FALLBACK_MODEL).toBe('claude-sonnet-5');
  });
});

describe('runYap', () => {
  it("streams Haiku's deltas and finishes with the guarded text", async () => {
    const fake = calls({
      stream: ['Todd needs 3 revised clips ', 'by Friday, 3 PM.'],
    });
    const events = await collect(
      runYap({ mode: 'condense', text: SOURCE }, fake, {
        cache: createYapCache(),
      })
    );
    expect(events.slice(0, 2)).toEqual([
      { type: 'delta', text: 'Todd needs 3 revised clips ' },
      { type: 'delta', text: 'by Friday, 3 PM.' },
    ]);
    expect(events.at(-1)).toEqual({
      type: 'done',
      text: 'Todd needs 3 revised clips by Friday, 3 PM.',
      original: SOURCE,
      missing: [],
      cached: false,
      model: 'primary',
    });
    expect(fake.stream.mock.calls[0]?.[0]).toMatchObject({ model: 'primary' });
    expect(fake.generate).not.toHaveBeenCalled();
  });

  it('serves the second request for the same text from the cache without a model call', async () => {
    const cache = createYapCache();
    const first = calls({
      stream: ['Todd needs 3 revised clips by Friday, 3 PM.'],
    });
    await collect(runYap({ mode: 'condense', text: SOURCE }, first, { cache }));
    const second = calls({});
    const events = await collect(
      runYap({ mode: 'condense', text: SOURCE }, second, { cache })
    );
    expect(events).toEqual([
      expect.objectContaining({
        type: 'done',
        text: 'Todd needs 3 revised clips by Friday, 3 PM.',
        cached: true,
      }),
    ]);
    expect(second.stream).not.toHaveBeenCalled();
  });

  it('keys the cache by mode and exact text', () => {
    expect(yapCacheKey('condense', 'a')).not.toBe(yapCacheKey('terse', 'a'));
    expect(yapCacheKey('condense', 'a')).not.toBe(
      yapCacheKey('condense', 'a ')
    );
  });

  it('retries on Sonnet when Haiku drops a name, number, date or link', async () => {
    const fake = calls({
      stream: ['Todd needs clips soon.'],
      generate: ['Todd needs 3 revised clips by Friday, 3 PM.'],
    });
    const events = await collect(
      runYap({ mode: 'condense', text: SOURCE }, fake, {
        cache: createYapCache(),
      })
    );
    const retry = fake.generate.mock.calls[0]?.[0];
    expect(retry).toMatchObject({ model: 'fallback' });
    expect(retry.system).toContain('3 PM');
    expect(events.at(-1)).toMatchObject({
      text: 'Todd needs 3 revised clips by Friday, 3 PM.',
      missing: [],
      model: 'fallback',
    });
  });

  it('reports what is still missing after the retry so the reader sees it', async () => {
    const fake = calls({
      stream: ['Todd needs clips soon.'],
      generate: ['Todd needs clips.'],
    });
    const events = await collect(
      runYap({ mode: 'terse', text: SOURCE }, fake, { cache: createYapCache() })
    );
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      missing: ['3', 'Friday', '3 PM'],
    });
  });

  it('falls back to Sonnet when Haiku fails outright', async () => {
    const fake = calls({
      stream: new Error('overloaded'),
      generate: ['Todd needs 3 revised clips by Friday, 3 PM.'],
    });
    const events = await collect(
      runYap({ mode: 'condense', text: SOURCE }, fake, {
        cache: createYapCache(),
      })
    );
    expect(events.at(-1)).toMatchObject({ model: 'fallback', missing: [] });
  });

  it('returns the source unchanged when the condensed text is not shorter', async () => {
    const short = 'Todd: 3 clips Friday.';
    const fake = calls({ stream: ['Todd wants 3 clips on Friday please.'] });
    const events = await collect(
      runYap({ mode: 'condense', text: short }, fake, {
        cache: createYapCache(),
      })
    );
    expect(events.at(-1)).toMatchObject({ text: short, missing: [] });
  });

  it('does not cache a result that still lost facts', async () => {
    const cache = createYapCache();
    await collect(
      runYap(
        { mode: 'condense', text: SOURCE },
        calls({
          stream: ['Todd needs clips.'],
          generate: ['Todd needs clips.'],
        }),
        { cache }
      )
    );
    expect(cache.get(yapCacheKey('condense', SOURCE))).toBeUndefined();
  });
});

describe('assist mode', () => {
  it('keeps a longer structured prompt (assist restructures, it does not compress)', async () => {
    const source = 'send Todd the 3 clips by Friday';
    const structured =
      'Goal: Send Todd the 3 clips by Friday.\nConstraints:\n- Deadline Friday.';
    const events = [];
    for await (const e of runYap(
      { mode: 'assist', text: source, skills: ['premium-studio-video'] },
      calls({ stream: [structured] }),
      { cache: createYapCache() }
    ))
      events.push(e);
    const done = events.find((e) => e.type === 'done');
    expect(done && 'text' in done && done.text).toBe(structured);
  });
});
