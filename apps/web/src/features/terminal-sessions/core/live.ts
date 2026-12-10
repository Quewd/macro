import { fireAndForget } from '@core/util/fireAndForget';
import { getMacroApiToken } from '@service-auth/fetch';
import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js';
import {
  appendPage,
  type BridgeClient,
  createBridgeClient,
  EMPTY_MIRROR,
  type HermesConversation,
  type HermesMessage,
  type Mirror,
  type TerminalSession,
} from './bridge';

const LIST_EVERY_MS = 5000;
const TAIL_EVERY_MS = 2000;
const HERMES_EVERY_MS = 10000;
const HERMES_TAIL_EVERY_MS = 5000;
/** Rounds skipped after a failed Hermes call before trying again. */
const FAILURE_BACKOFF_ROUNDS = 3;

let shared: BridgeClient | undefined;
export function bridgeClient(): BridgeClient {
  shared ??= createBridgeClient(
    (url, init) => fetch(url, init),
    // The signed-in person's Quewd token; signed out = no bridge.
    () => getMacroApiToken().catch(() => undefined)
  );
  return shared;
}

/** The sessions on this Mac, refreshed while mounted. */
export function createTerminalSessionList(client = bridgeClient()) {
  const [sessions, setSessions] = createSignal<TerminalSession[]>([]);
  const [available, setAvailable] = createSignal(false);
  let stopped = false;
  const load = async () => {
    const next = await client.list();
    if (stopped) return;
    setAvailable(next !== undefined);
    setSessions(next ?? []);
  };
  fireAndForget(load(), 'terminal-sessions.list');
  const timer = setInterval(
    () => fireAndForget(load(), 'terminal-sessions.list'),
    LIST_EVERY_MS
  );
  onCleanup(() => {
    stopped = true;
    clearInterval(timer);
  });
  return { sessions, available };
}

/** One session's mirror, tailing new lines while mounted. */
export function createTerminalMirror(
  session: Accessor<TerminalSession>,
  client = bridgeClient()
) {
  const [mirror, setMirror] = createSignal<Mirror>(EMPTY_MIRROR);
  const [latest, setLatest] = createSignal<TerminalSession>(untrack(session));
  const [loaded, setLoaded] = createSignal(false);
  let busy = false;
  let stopped = false;
  const pull = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const current = untrack(session);
      const offset = mirror().offset;
      const page = await client.read(current.source, current.id, offset);
      if (stopped || !page) return;
      setLatest(page.session);
      setMirror((m) => appendPage(m, page, offset));
      setLoaded(true);
    } finally {
      busy = false;
    }
  };
  fireAndForget(pull(), 'terminal-sessions.tail');
  const timer = setInterval(
    () => fireAndForget(pull(), 'terminal-sessions.tail'),
    TAIL_EVERY_MS
  );
  onCleanup(() => {
    stopped = true;
    clearInterval(timer);
  });
  return { mirror, session: latest, loaded };
}

/** Hermes' conversations, refreshed while mounted. */
export function createHermesConversationList(client = bridgeClient()) {
  const [conversations, setConversations] = createSignal<HermesConversation[]>(
    []
  );
  let stopped = false;
  let busy = false;
  let skip = 0;
  const load = async () => {
    if (busy || stopped) return;
    // After a failure, wait a few rounds before asking again.
    if (skip > 0) {
      skip--;
      return;
    }
    busy = true;
    try {
      const next = await client.hermesConversations();
      if (stopped) return;
      if (next === undefined) skip = FAILURE_BACKOFF_ROUNDS;
      setConversations(next ?? []);
    } finally {
      busy = false;
    }
  };
  fireAndForget(load(), 'hermes.list');
  const timer = setInterval(
    () => fireAndForget(load(), 'hermes.list'),
    HERMES_EVERY_MS
  );
  onCleanup(() => {
    stopped = true;
    clearInterval(timer);
  });
  return conversations;
}

/** One Hermes conversation's recent messages, refreshed while mounted. */
export function createHermesMirror(key: string, client = bridgeClient()) {
  const [messages, setMessages] = createSignal<HermesMessage[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  let stopped = false;
  let busy = false;
  let skip = 0;
  const load = async () => {
    if (busy || stopped) return;
    if (skip > 0) {
      skip--;
      return;
    }
    busy = true;
    try {
      const next = await client.hermesMessages(key);
      if (stopped) return;
      if (!next) {
        skip = FAILURE_BACKOFF_ROUNDS;
        return;
      }
      setMessages(next);
      setLoaded(true);
    } finally {
      busy = false;
    }
  };
  fireAndForget(load(), 'hermes.read');
  const timer = setInterval(
    () => fireAndForget(load(), 'hermes.read'),
    HERMES_TAIL_EVERY_MS
  );
  onCleanup(() => {
    stopped = true;
    clearInterval(timer);
  });
  return { messages, loaded };
}
