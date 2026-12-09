import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { makeEventListener } from '@solid-primitives/event-listener';
import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import {
  type AgentNotificationLike,
  DEFAULT_NUDGE_DELAY_MINUTES,
  type NudgeCandidate,
  nudgeCandidates,
  nudgeText,
  parseNudgeDelayMinutes,
  planNudges,
} from '../core/session-attention';

const DELAY_STORAGE = createUserScopedStorage('quewd:agent-nudge-delay');
const NUDGED_STORAGE = createUserScopedStorage('quewd:agent-nudged');
const DELAY_SAVED_EVENT = 'quewd:agent-nudge-delay-saved';
/** Ids kept for "never twice"; older ones are past the nudge window anyway. */
const NUDGED_KEEP = 500;

export function readNudgeDelayMinutes(userId: string): number {
  return parseNudgeDelayMinutes(DELAY_STORAGE.read(userId));
}

export function saveNudgeDelayMinutes(userId: string, minutes: number) {
  DELAY_STORAGE.write(userId, String(minutes));
  window.dispatchEvent(new Event(DELAY_SAVED_EVENT));
}

/** The saved delay for the settings page, following saves in any tab. */
export function createNudgeDelaySetting(userId: string) {
  const [minutes, setMinutes] = createSignal(readNudgeDelayMinutes(userId));
  const reload = () => setMinutes(readNudgeDelayMinutes(userId));
  makeEventListener(window, DELAY_SAVED_EVENT, reload);
  makeEventListener(window, 'storage', reload);
  return {
    minutes,
    setMinutes: (next: number) => saveNudgeDelayMinutes(userId, next),
  };
}

function readNudged(userId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(NUDGED_STORAGE.read(userId) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

export type SessionNudge = {
  title: string;
  body: string;
  /** The session the click opens: the only one, or the newest of several. */
  sessionId: string;
};

/**
 * One desktop notification when a session the agent stopped in is still
 * unopened after the user's delay (default 30 minutes), once per turn, never
 * for a muted session. Needs you is notified by the server at once; nothing
 * else about a session notifies.
 */
export function useAgentSessionNudges<
  Item extends AgentNotificationLike,
>(deps: {
  userId: Accessor<string | undefined>;
  notifications: Accessor<readonly Item[]>;
  isRead: (notification: Item) => boolean;
  mutedIds: Accessor<ReadonlySet<string>>;
  show: (nudge: SessionNudge) => void;
  now?: () => number;
}) {
  const clock = deps.now ?? Date.now;
  const [now, setNow] = createSignal(clock());
  const tick = setInterval(() => setNow(clock()), 60_000);
  onCleanup(() => clearInterval(tick));

  createEffect(() => {
    const userId = deps.userId();
    if (!userId) return;
    const delayMinutes = readNudgeDelayMinutes(userId);
    if (delayMinutes === 0) return;
    const muted = deps.mutedIds();
    const candidates = nudgeCandidates(
      deps.notifications(),
      deps.isRead,
      (id) => muted.has(id)
    );
    const nudged = readNudged(userId);
    const plan = planNudges(
      candidates,
      now(),
      delayMinutes * 60_000,
      new Set(nudged)
    );
    if (plan.due.length === 0) return;
    const ids = plan.due.flatMap((due: NudgeCandidate) =>
      due.attention.noticeId ? [due.attention.noticeId] : []
    );
    // Record first: a failed popup must not turn into a nudge every minute.
    NUDGED_STORAGE.write(
      userId,
      JSON.stringify([...nudged, ...ids].slice(-NUDGED_KEEP))
    );
    const newest = plan.due.toSorted(
      (a, b) => b.attention.since - a.attention.since
    )[0];
    deps.show({ ...nudgeText(plan.due), sessionId: newest.sessionId });
  });
}

/**
 * The minute clock and saved delay the sidebar needs to move a Stopped
 * session under Waiting on you once its delay passes.
 */
export function createWaitingOnYouClock(userId: Accessor<string | undefined>) {
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(tick));
  const [saves, setSaves] = createSignal(0);
  const saved = () => setSaves((count) => count + 1);
  makeEventListener(window, DELAY_SAVED_EVENT, saved);
  makeEventListener(window, 'storage', saved);
  const delayMs = () => {
    saves();
    const id = userId();
    const minutes = id
      ? readNudgeDelayMinutes(id)
      : DEFAULT_NUDGE_DELAY_MINUTES;
    // Off turns the nudge off; Stopped sessions still list after the default.
    return (minutes || DEFAULT_NUDGE_DELAY_MINUTES) * 60_000;
  };
  return { now, delayMs };
}
