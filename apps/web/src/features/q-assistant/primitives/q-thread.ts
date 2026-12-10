import { startPendingSession } from '@app/features/block-agent/context/pending-session';
import { t } from '@app/lib/i18n';
import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { createSignal } from 'solid-js';
import { z } from 'zod';

/**
 * Q's one ongoing thread per person: an agent session created the first time
 * they open Q and reopened every time after, never a blank new one. Its id is
 * remembered per user, so Home, the agent block and Recents agree on it.
 */
const STORAGE = createUserScopedStorage('quewd:q-thread');

const SAVED_SCHEMA = z.object({ version: z.literal(1), sessionId: z.string() });

const [ids, setIds] = createSignal<Readonly<Record<string, string>>>({});

function readSaved(userId: string): string | undefined {
  const raw = STORAGE.read(userId);
  if (raw === null) return undefined;
  try {
    const parsed = SAVED_SCHEMA.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.sessionId : undefined;
  } catch {
    return undefined;
  }
}

/** The person's Q thread id, if they have opened Q before. Reactive. */
export function qThreadId(userId: string | undefined): string | undefined {
  if (!userId) return undefined;
  const known = ids()[userId];
  if (known) return known;
  return readSaved(userId);
}

export function rememberQThreadId(userId: string, sessionId: string) {
  STORAGE.write(userId, JSON.stringify({ version: 1, sessionId }));
  setIds((current) => ({ ...current, [userId]: sessionId }));
}

export function isQThread(
  userId: string | undefined,
  sessionId: string | undefined
): boolean {
  return Boolean(sessionId) && qThreadId(userId) === sessionId;
}

/**
 * The person's Q thread, creating it on first use. `create` starts the
 * session and returns its id.
 */
export function ensureQThread(userId: string, create: () => string): string {
  const existing = qThreadId(userId);
  if (existing) return existing;
  const sessionId = create();
  rememberQThreadId(userId, sessionId);
  return sessionId;
}

/** The person's Q thread id, starting the session (no prompt) the first time. */
export function startQThread(userId: string): string {
  return ensureQThread(userId, () =>
    startPendingSession({
      userId,
      submitSurface: 'home',
      instructions: t('qAssistant.instructions'),
    })
  );
}
