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
};

export type AttentionInput = {
  turnState?: string | null;
  archived?: boolean;
  notices: readonly SessionNotice[];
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
const WAITING = 'agent_session_waiting_for_input';
const AGENT_TAGS: ReadonlySet<string> = new Set([
  SETTLED,
  WAITING,
  'agent_session_mentioned',
]);

const ASK_OPENERS =
  /^(should i|shall i|do you|did you|would you|could you|can you|will you|want me to|which|what|how|when|where|is it|are you|is that|does that|let me know|tell me|please (confirm|choose|pick|tell|let me know|review|approve)|confirm|ok to|okay to)\b/i;

/** The last sentence of some prose, without trailing markdown or whitespace. */
function lastSentence(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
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
  return ASK_OPENERS.test(last.replace(/^[-–•\d.)\s]+/, ''));
}

/** The one attention state of a conversation. */
export function sessionAttention(input: AttentionInput): Attention {
  const unreadNotices = input.notices
    .filter((notice) => AGENT_TAGS.has(notice.tag) && !notice.read)
    .toSorted((a, b) => b.createdAt - a.createdAt);
  const unread = unreadNotices.length;
  if (input.archived) return { state: 'done', unread, since: 0 };
  const turn = input.turnState;
  if (turn === 'blocked') {
    const waiting = unreadNotices.find((notice) => notice.tag === WAITING);
    return {
      state: 'needs_you',
      unread,
      since: waiting?.createdAt ?? 0,
      noticeId: waiting?.id,
    };
  }
  if (turn === 'running' || turn === 'stopping' || turn === 'starting')
    return { state: 'working', unread, since: 0 };

  const newest = unreadNotices.find(
    (notice) => notice.tag === SETTLED || notice.tag === WAITING
  );
  if (!newest) return { state: 'done', unread, since: 0 };
  const asks = newest.tag === WAITING || asksUser(newest.text);
  return {
    state: asks ? 'needs_you' : 'stopped',
    unread,
    since: newest.createdAt,
    noticeId: newest.id,
  };
}

export const DEFAULT_NUDGE_DELAY_MINUTES = 30;
/** Turn ends older than this when the app starts are listed, not nudged. */
const NUDGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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
