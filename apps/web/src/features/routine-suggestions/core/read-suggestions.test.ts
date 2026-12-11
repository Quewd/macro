import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { NO_SUGGESTIONS, suggestionsOrNone } from './read-suggestions';

describe('suggestionsOrNone', () => {
  it('reads suggestions that are off for the person as none', () => {
    const result = suggestionsOrNone(
      err([{ code: 'NOT_FOUND', message: 'We couldn’t find that' }])
    );
    expect(result._unsafeUnwrap()).toEqual(NO_SUGGESTIONS);
  });

  it('keeps a real failure a failure', () => {
    const result = suggestionsOrNone(
      err([{ code: 'SERVER_ERROR', message: 'Something went wrong' }])
    );
    expect(result.isErr()).toBe(true);
  });

  it('passes suggestions through', () => {
    const answer = { status: 'ready' as const, suggestions: [] };
    expect(suggestionsOrNone(ok(answer))._unsafeUnwrap()).toBe(answer);
  });
});
