/**
 * Client for the lessons agents learn from their own mistakes, on the
 * cognition service. Types mirror the `lessons` crate's API models (not yet
 * in the generated schemas; replace with generated types on the next codegen
 * run).
 */
import { SERVER_HOSTS } from '@core/constant/servers';
import {
  type FetchWithTokenErrorCode,
  fetchWithToken,
} from '@core/util/fetchWithToken';
import type { ObjectLike, ResultError } from '@core/util/result';
import type { SafeFetchInit } from '@core/util/safeFetch';
import type { Result } from 'neverthrow';

const dcsHost: string = SERVER_HOSTS['cognition-service'];

function lessonsFetch(
  url: string,
  init?: SafeFetchInit
): Promise<Result<void, ResultError<FetchWithTokenErrorCode>[]>>;
function lessonsFetch<T extends ObjectLike>(
  url: string,
  init?: SafeFetchInit
): Promise<Result<T, ResultError<FetchWithTokenErrorCode>[]>>;
function lessonsFetch<T extends ObjectLike = never>(
  url: string,
  init?: SafeFetchInit
):
  | Promise<Result<T, ResultError<FetchWithTokenErrorCode>[]>>
  | Promise<Result<void, ResultError<FetchWithTokenErrorCode>[]>> {
  return fetchWithToken<T>(`${dcsHost}${url}`, init);
}

export type LessonSource =
  | 'tool_failure'
  | 'user_correction'
  | 'user_rejection'
  | 'agent_note';

export type Lesson = {
  id: string;
  /** The kind of task it applies to, such as `tasks` or `tool:SendEmail`. */
  scope: string;
  tried: string;
  wentWrong: string;
  doInstead: string;
  source: LessonSource;
  /** Which agent learned it: `quew`, `claude-code`, `codex`, ... */
  agent: string;
  status: 'active' | 'retired';
  /** Proved right enough times to be loaded ahead of the rest. */
  promoted: boolean;
  confirmations: number;
  contradictions: number;
  occurrences: number;
  timesLoaded: number;
  createdAt: string;
  updatedAt: string;
};

export const lessonsClient = {
  /** The caller's lessons, newest first, retired ones included. */
  async list() {
    return await lessonsFetch<{ lessons: Lesson[] }>(
      '/lessons?includeRetired=true',
      { method: 'GET' }
    );
  },

  /** Forget one lesson. */
  async remove(id: string) {
    return await lessonsFetch(`/lessons/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
