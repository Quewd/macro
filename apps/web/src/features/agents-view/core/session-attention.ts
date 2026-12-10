/**
 * One attention state per conversation, and when to nudge about it.
 *
 * Working: the agent's turn is open. Needs you: it is blocked on a permission,
 * question or approval, or its last words ask the user something. Stopped: the
 * turn ended and nobody has opened it since. Done: read, or archived.
 *
 * Only Needs you notifies at once (the server's waiting-for-input
 * notification). Stopped nudges once, after a delay, while still unread.
 * Messages, tool calls and progress never notify.
 */

import { match } from 'ts-pattern';

export type AttentionState = 'working' | 'needs_you' | 'stopped' | 'done';

/** The notification kinds an agent session carries, as the row sees them. */
export type SessionNotice = {
  id: string;
  tag: string;
  read: boolean;
  /** Epoch millis. */
  createdAt: number;
  /** The agent's last prose (settled) or its question (waiting). */
  text?: string | null;
  /**
   * The server's reminders, filed as settled: `nudge` (a later reminder about
   * an unread turn end, for the phone) and `stalled` (a running turn with no
   * output for a while).
   */
  stopReason?: string | null;
};

export type AttentionInput = {
  turnState?: string | null;
  archived?: boolean;
  notices: readonly SessionNotice[];
  /** When the session last changed (epoch millis), if known. */
  activityAt?: number;
  /** Whether the session is showing a live tool line right now. */
  liveActivity?: boolean;
};

export type Attention = {
  state: AttentionState;
  /** Unread agent notifications on the session. */
  unread: number;
  /** When the newest unread turn end or question arrived; 0 when none. */
  since: number;
  /** The unread notice that put the session in its state, if any. */
  noticeId?: string;
};

const SETTLED = 'agent_session_settled';
const NUDGE = 'nudge';
const STALLED = 'stalled';
const WAITING = 'agent_session_waiting_for_input';
const AGENT_TAGS: ReadonlySet<string> = new Set([
  SETTLED,
  WAITING,
  'agent_session_mentioned',
]);

const ASK_OPENERS =
  /^(should i|shall i|do you|did you|would you|could you|can you|will you|want me to|is it|are you|is that|does that|let me know|tell me|please (confirm|choose|pick|tell|let me know|review|approve)|ok to|okay to|if you'd like|if you want|if that works)\b/i;

/** The last sentence of some prose, without trailing markdown or whitespace. */
function lastSentence(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    // An unclosed fence runs to the end, as in the server's rule.
    .replace(/```[\s\S]*$/, ' ')
    .replace(/[*_`>#]+/g, ' ')
    .trim();
  const parts = plain
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.at(-1) ?? '';
}

/** Whether an agent's last words ask the user something. Cheap, no model. */
export function asksUser(text: string | null | undefined): boolean {
  if (!text) return false;
  const last = lastSentence(text);
  if (!last) return false;
  if (/\?\s*\)?$/.test(last)) return true;
  return ASK_OPENERS.test(
    last.replace(/^[-–•\d.)\s]+/, '').replaceAll('\u2019', "'")
  );
}

/** The one attention state of a conversation. */
export function sessionAttention(input: AttentionInput): Attention {
  // A nudge repeats a turn end already here; it neither restarts the wait
  // nor counts again.
  const unreadNotices = input.notices
    .filter(
      (notice) =>
        AGENT_TAGS.has(notice.tag) &&
        !notice.read &&
        notice.stopReason !== NUDGE
    )
    .toSorted((a, b) => b.createdAt - a.createdAt);
  const unread = unreadNotices.length;
  if (input.archived) return { state: 'done', unread, since: 0 };
  const turn = input.turnState;
  const stalled = unreadNotices.find((notice) => notice.stopReason === STALLED);
  if (turn === 'blocked') {
    const waiting = unreadNotices.find((notice) => notice.tag === WAITING);
    return {
      state: 'needs_you',
      unread,
      since: waiting?.createdAt ?? 0,
      noticeId: waiting?.id,
    };
  }
  if (turn === 'running' || turn === 'stopping' || turn === 'starting') {
    // The server saw no output for a while: still open, but not moving.
    // ...until it moves again.
    const movedSince =
      input.liveActivity || (input.activityAt ?? 0) > (stalled?.createdAt ?? 0);
    if (stalled && stalled === unreadNotices[0] && !movedSince)
      return {
        state: 'stopped',
        unread,
        since: stalled.createdAt,
        noticeId: stalled.id,
      };
    return { state: 'working', unread, since: 0 };
  }

  const newest = unreadNotices.find(
    (notice) => notice.tag === SETTLED || notice.tag === WAITING
  );
  // The runtime dropped: whatever it was doing is not moving.
  if (!newest)
    return {
      state: turn === 'disconnected' ? 'stopped' : 'done',
      unread,
      since: 0,
    };
  const asks = newest.tag === WAITING || asksUser(newest.text);
  return {
    state: asks ? 'needs_you' : 'stopped',
    unread,
    since: newest.createdAt,
    noticeId: newest.id,
  };
}

export const DEFAULT_NUDGE_DELAY_MINUTES = 30;
/**
 * Turn ends older than this when the app starts are listed, not nudged; the
 * rest come as one summary on launch ("3 sessions are waiting on you").
 */
const NUDGE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Whether a conversation belongs under Waiting on you right now. */
export function isWaitingOnYou(
  attention: Attention,
  now: number,
  delayMs: number
): boolean {
  if (attention.state === 'needs_you') return true;
  return attention.state === 'stopped' && now - attention.since >= delayMs;
}

export type NudgeCandidate = {
  sessionId: string;
  name: string;
  attention: Attention;
  muted: boolean;
};

export type NudgePlan = {
  /** Sessions to nudge about now, in one notification. */
  due: NudgeCandidate[];
  /** When the next Stopped session comes due; undefined when none will. */
  nextAt?: number;
};

/**
 * Stopped sessions still unread `delayMs` after their turn ended, each turn
 * at most once (`nudged` holds the notice ids already nudged). Needs you is
 * never nudged here: the server already notified it at once.
 */
export function planNudges(
  candidates: readonly NudgeCandidate[],
  now: number,
  delayMs: number,
  nudged: ReadonlySet<string>
): NudgePlan {
  const due: NudgeCandidate[] = [];
  let nextAt: number | undefined;
  for (const candidate of candidates) {
    const { attention } = candidate;
    if (attention.state !== 'stopped' || candidate.muted) continue;
    if (!attention.noticeId || nudged.has(attention.noticeId)) continue;
    const at = attention.since + delayMs;
    if (now < at) {
      nextAt = nextAt === undefined ? at : Math.min(nextAt, at);
      continue;
    }
    if (now - attention.since > NUDGE_MAX_AGE_MS) continue;
    due.push(candidate);
  }
  return { due, nextAt };
}

/** The nudge's wording: one notification however many are due. */
export function nudgeText(due: readonly NudgeCandidate[]): {
  title: string;
  body: string;
} {
  if (due.length === 1)
    return {
      title: due[0].name || 'Agent session',
      body: 'Stopped and waiting on you. Open it to push it along.',
    };
  return {
    title: `${due.length} sessions are waiting on you`,
    body: due
      .map((item) => item.name || 'Agent session')
      .slice(0, 4)
      .join(', '),
  };
}

/** The fields of a user notification the attention rules read. */
export type AgentNotificationLike = {
  id: string;
  created_at: string;
  notification_metadata: { tag: string; content?: unknown };
};

function stringField(content: unknown, key: string): string | undefined {
  if (typeof content !== 'object' || content === null) return undefined;
  const value = (content as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

/** A notification as an attention notice; `read` comes from the caller's read rule. */
export function sessionNotice(
  notification: AgentNotificationLike,
  read: boolean
): SessionNotice {
  const { tag, content } = notification.notification_metadata;
  const created = new Date(notification.created_at).getTime();
  return {
    id: notification.id,
    tag,
    read,
    createdAt: Number.isNaN(created) ? 0 : created,
    text:
      tag === WAITING
        ? stringField(content, 'question')
        : stringField(content, 'excerpt'),
    stopReason: stringField(content, 'stopReason'),
  };
}

/** Agent session notifications grouped into nudge candidates, one per session. */
export function nudgeCandidates<Item extends AgentNotificationLike>(
  notifications: readonly Item[],
  isRead: (notification: Item) => boolean,
  isMuted: (sessionId: string) => boolean
): NudgeCandidate[] {
  const bySession = new Map<
    string,
    { name: string; notices: SessionNotice[] }
  >();
  for (const notification of notifications) {
    const { tag, content } = notification.notification_metadata;
    if (!AGENT_TAGS.has(tag)) continue;
    const sessionId = stringField(content, 'sessionId');
    if (!sessionId) continue;
    const entry = bySession.get(sessionId) ?? {
      name: stringField(content, 'sessionName') ?? '',
      notices: [],
    };
    entry.notices.push(sessionNotice(notification, isRead(notification)));
    bySession.set(sessionId, entry);
  }
  return [...bySession].map(([sessionId, entry]) => ({
    sessionId,
    name: entry.name,
    // The feed carries no turn state; an unread turn end is what it knows.
    attention: sessionAttention({ notices: entry.notices }),
    muted: isMuted(sessionId),
  }));
}

/** The saved delay, in minutes; 0 turns nudges off. */
export function parseNudgeDelayMinutes(raw: string | null): number {
  if (raw === null) return DEFAULT_NUDGE_DELAY_MINUTES;
  const minutes = Number(raw);
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 24 * 60
    ? minutes
    : DEFAULT_NUDGE_DELAY_MINUTES;
}

export const NUDGE_DELAY_CHOICES = [0, 10, 30, 60, 120, 240] as const;

/**
 * Whether a new notification may pop up the moment it arrives. A turn end
 * that asks nothing waits for the nudge; one ending on a question is Needs
 * you and pops up now (older servers still file those as turn ends).
 */
export function popsUpAtOnce(
  notification: Pick<AgentNotificationLike, 'notification_metadata'>
): boolean {
  const { tag, content } = notification.notification_metadata;
  if (tag !== SETTLED) return true;
  const stopReason = stringField(content, 'stopReason');
  // The desktop nudges on its own schedule; the server's nudge is for the phone.
  if (stopReason === NUDGE) return false;
  if (stopReason === STALLED) return true;
  return asksUser(stringField(content, 'excerpt'));
}

/** The row's status face for an attention state. */
export function attentionGlyph(
  attention: Attention,
  failed: boolean
): 'idle' | 'working' | 'waiting' | 'unread' | 'failed' {
  return match(attention.state)
    .with('needs_you', () => 'waiting' as const)
    .with('working', () => 'working' as const)
    .with('stopped', () => (failed ? ('failed' as const) : ('unread' as const)))
    .with('done', () => (failed ? ('failed' as const) : ('idle' as const)))
    .exhaustive();
}

/** The i18n key of the label beside a row's title; none when there is nothing to say. */
export function attentionLabelKey(
  state: AttentionState
): 'agentWork.rowNeedsYou' | 'agentWork.rowStopped' | undefined {
  return match(state)
    .with('needs_you', () => 'agentWork.rowNeedsYou' as const)
    .with('stopped', () => 'agentWork.rowStopped' as const)
    .with('working', () => undefined)
    .with('done', () => undefined)
    .exhaustive();
}
