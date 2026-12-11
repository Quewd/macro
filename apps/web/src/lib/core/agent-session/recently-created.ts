/**
 * Sessions this tab created a moment ago.
 *
 * A session's id exists here before it exists on the server: the id is minted
 * on the client and the block opens against it (`pending-session.ts`), so the
 * first read can reach the harness within milliseconds of - sometimes ahead
 * of - the create that makes it real. A read the harness holds no grant for
 * is refused, and a refusal looks the same whether the grant is missing or
 * merely not there yet.
 *
 * An id in here says a refusal has an innocent reading available: this tab
 * created this session seconds ago, so "not yours" is far more likely to be
 * "not yet" than a session that was never ours. {@link AgentSession} retries
 * those instead of reporting a dead end.
 *
 * A wall-clock window rather than a handle passed down from the create on
 * purpose: the read that loses the race is often not the one the create
 * started. A reload, a second surface, or a navigation opens its own read
 * with no reference to the creating code path at all, and that read has to be
 * covered too.
 */

import { createSignal } from 'solid-js';

/**
 * How long after its create a session's refusal is read as "not yet".
 *
 * Long enough to cover a create still settling, short enough that a session
 * genuinely shared away from this viewer is reported honestly rather than
 * retried for a visibly long time.
 */
const GRACE_MS = 30_000;

/**
 * Ids this tab minted whose create has not answered yet. The server has no
 * row for them, so reads about the entity (its access state) can only 404;
 * readers wait on this instead. A signal, so a waiting read starts once the
 * create answers.
 */
const [minted, setMinted] = createSignal<ReadonlySet<string>>(new Set());

/** This tab minted `id` and its create is in flight. */
export function markSessionMinted(id: string): void {
  setMinted((current) => new Set(current).add(id));
}

/** The create for `id` is over (answered or failed): stop waiting on it. */
export function forgetSessionMinted(id: string): void {
  if (!minted().has(id)) return;
  setMinted((current) => {
    const next = new Set(current);
    next.delete(id);
    return next;
  });
}

/** Whether `id` is a session this tab minted whose create is still in flight. */
export function awaitingCreate(id: string): boolean {
  return minted().has(id);
}

const createdAt = new Map<string, number>();

/** Drop everything past the window, so the map tracks open tabs, not history. */
function prune(now: number): void {
  for (const [id, at] of createdAt) {
    if (now - at >= GRACE_MS) createdAt.delete(id);
  }
}

/** This tab's create for `id` has answered: it is ours, even if not readable yet. */
export function markSessionCreated(id: string): void {
  forgetSessionMinted(id);
  const now = Date.now();
  prune(now);
  createdAt.set(id, now);
}

/**
 * Whether this tab created `id` recently enough that a refusal should be
 * read as a create that has not landed.
 */
export function createdRecently(id: string): boolean {
  const at = createdAt.get(id);
  if (at === undefined) return false;
  if (Date.now() - at < GRACE_MS) return true;
  createdAt.delete(id);
  return false;
}

/**
 * Stop treating `id` as newly created.
 *
 * Called once a load has succeeded: the grant is demonstrably visible, so a
 * later refusal is a real one - access taken away rather than not yet given -
 * and must be reported rather than retried.
 */
export function forgetSessionCreated(id: string): void {
  createdAt.delete(id);
}
