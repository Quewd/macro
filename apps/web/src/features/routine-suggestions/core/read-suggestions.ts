import type { ResultError } from '@core/util/result';
import { Telemetry } from '@macro-inc/observability';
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
 *
 * The server sends no separate "feature off" signal, so a wrong host or an
 * undeployed route also reads as none; the breadcrumb keeps those findable.
 */
export function suggestionsOrNone<E extends string>(
  result: Result<RoutineSuggestions, ResultError<E>[]>
): Result<RoutineSuggestions, ResultError<E>[]> {
  if (!result.isErr()) return result;
  const notFound = result.error.find((e) => e.code === 'NOT_FOUND');
  if (!notFound) return result;
  Telemetry.info('routine_suggestions.not_found_as_none', {
    message: notFound.message,
  });
  return ok(NO_SUGGESTIONS);
}
