import type { ResultError } from '@core/util/result';
import type { RoutineSuggestions } from '@service-scheduled-action/generated/schemas';
import { ok, type Result } from 'neverthrow';

/** What a person whose suggestions are off is shown: nothing, not a failure. */
export const NO_SUGGESTIONS: RoutineSuggestions = {
  status: 'none',
  suggestions: [],
};

/**
 * The server answers 404 while suggestions are off for the person. That is
 * an empty list, so onboarding and the sidebars don't say "Couldn't load
 * suggestions." about something that never failed.
 */
export function suggestionsOrNone<E extends string>(
  result: Result<RoutineSuggestions, ResultError<E>[]>
): Result<RoutineSuggestions, ResultError<E>[]> {
  if (result.isErr() && result.error.some((e) => e.code === 'NOT_FOUND'))
    return ok(NO_SUGGESTIONS);
  return result;
}
