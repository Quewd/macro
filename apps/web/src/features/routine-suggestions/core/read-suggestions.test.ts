import { err, ok } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_SUGGESTIONS, suggestionsOrNone } from './read-suggestions';

const telemetry = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('@macro-inc/observability', () => ({ Telemetry: telemetry }));

describe('suggestionsOrNone', () => {
  beforeEach(() => telemetry.info.mockClear());

  it('reads suggestions that are off for the person as none', () => {
    const result = suggestionsOrNone(
      err([{ code: 'NOT_FOUND', message: 'We couldn’t find that' }])
    );
    expect(result._unsafeUnwrap()).toEqual(NO_SUGGESTIONS);
  });

  it('leaves a breadcrumb when a 404 is read as none', () => {
    suggestionsOrNone(
      err([{ code: 'NOT_FOUND', message: 'We couldn’t find that' }])
    );
    expect(telemetry.info).toHaveBeenCalledTimes(1);
    expect(telemetry.info).toHaveBeenCalledWith(
      'routine_suggestions.not_found_as_none',
      { message: 'We couldn’t find that' }
    );
  });

  it('keeps a real failure a failure, with no breadcrumb', () => {
    const result = suggestionsOrNone(
      err([{ code: 'SERVER_ERROR', message: 'Something went wrong' }])
    );
    expect(result.isErr()).toBe(true);
    expect(telemetry.info).not.toHaveBeenCalled();
  });

  it('passes suggestions through, with no breadcrumb', () => {
    const answer = { status: 'ready' as const, suggestions: [] };
    expect(suggestionsOrNone(ok(answer))._unsafeUnwrap()).toBe(answer);
    expect(telemetry.info).not.toHaveBeenCalled();
  });
});
