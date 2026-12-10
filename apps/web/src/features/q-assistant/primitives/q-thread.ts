import {
  pendingSession,
  startPendingSession,
} from '@app/features/block-agent/context/pending-session';
import { t } from '@app/lib/i18n';
import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { agentHarnessServiceClient } from '@service-agent-harness/client';
import { createEffect, createRoot, createSignal } from 'solid-js';
import { z } from 'zod';

/**
 * Q's one ongoing thread per person: an agent session created the first time
 * they open Q and reopened every time after, never a blank new one. The
 * server keeps its id, so every device opens the same thread; this browser
 * also remembers it, so Home, the agent block and Recents agree on it before
 * the server answers and while offline.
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

/** Where the Q thread is kept for every device. */
export type QThreadServer = {
  /** The saved thread, or undefined when there is none or the server can't say. */
  read: () => Promise<string | undefined>;
  /** Save `sessionId`, an existing session the person owns, as their thread. */
  save: (sessionId: string) => Promise<void>;
};

const server: QThreadServer = {
  read: async () => {
    const result = await agentHarnessServiceClient.getQThread();
    return result.isOk() ? (result.value.sessionId ?? undefined) : undefined;
  },
  save: async (sessionId) => {
    await agentHarnessServiceClient.setQThread(sessionId);
  },
};

const reads = new Map<string, Promise<string | undefined>>();

/**
 * Read the person's Q thread from the server once per page and remember it
 * here, so a thread started on another device replaces this browser's.
 */
export function syncQThread(
  userId: string,
  store: QThreadServer = server
): Promise<string | undefined> {
  const known = reads.get(userId);
  if (known) return known;
  const read = store
    .read()
    .catch(() => undefined)
    .then((sessionId) => {
      if (sessionId) rememberQThreadId(userId, sessionId);
      return sessionId;
    });
  reads.set(userId, read);
  return read;
}

/** Forget the server reads, so the next open asks again. For tests. */
export function resetQThreadSync() {
  reads.clear();
}

/**
 * Save the thread once its session exists: a session started a moment ago is
 * still being created, and the server only takes one the person owns.
 */
function saveWhenCreated(
  userId: string,
  sessionId: string,
  store: QThreadServer
) {
  const pending = pendingSession(sessionId);
  if (!pending) {
    void store.save(sessionId).catch(() => undefined);
    return;
  }
  createRoot((dispose) => {
    createEffect(() => {
      const created = pending.sessionId();
      if (created) {
        dispose();
        if (created !== sessionId) rememberQThreadId(userId, created);
        void store.save(created).catch(() => undefined);
      } else if (pending.failed()) {
        dispose();
      }
    });
  });
}

/**
 * The person's Q thread on every device: the server's if it has one, else
 * this browser's (saved to the server so other devices find it), else a new
 * session started with `create` and saved once it exists.
 */
export async function openQThread(
  userId: string,
  create: () => string = () => startQSession(userId),
  store: QThreadServer = server
): Promise<string> {
  const saved = await syncQThread(userId, store);
  if (saved) return saved;
  const local = qThreadId(userId);
  if (local) {
    void store.save(local).catch(() => undefined);
    return local;
  }
  const sessionId = ensureQThread(userId, create);
  saveWhenCreated(userId, sessionId, store);
  return sessionId;
}

/** Start Q's session with no prompt. */
function startQSession(userId: string): string {
  return startPendingSession({
    userId,
    submitSurface: 'home',
    instructions: t('qAssistant.instructions'),
  });
}
