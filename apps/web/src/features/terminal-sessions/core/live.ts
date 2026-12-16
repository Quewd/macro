import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';
import { fireAndForget } from '@core/util/fireAndForget';
import { isLoopback } from '@core/util/localStorageUrl';
import { isTauri } from '@core/util/platform';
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
import {
  type CloudSession,
  computerName,
  createCacheWriter,
  createCloudSender,
  fromCloud,
  type ListSource,
  pickSessions,
  readCache,
  toCloud,
} from './cloud';

const LIST_EVERY_MS = 5000;
const TAIL_EVERY_MS = 2000;
const HERMES_EVERY_MS = 10000;
const HERMES_TAIL_EVERY_MS = 5000;
/** Rounds skipped after a failed Hermes call before trying again. */
const FAILURE_BACKOFF_ROUNDS = 3;

/**
 * A client for the page it runs on. The bridge is a process on the Mac, for
 * the desktop app and a page served from that Mac; the website never asks a
 * visitor's computer for it.
 */
export function bridgeClientFor(page: {
  hostname: string;
  desktopApp: boolean;
}): BridgeClient {
  return createBridgeClient(
    (url, init) => fetch(url, init),
    // The signed-in person's Quewd token; signed out = no bridge.
    async () =>
      page.desktopApp || isLoopback(page.hostname)
        ? getMacroApiToken().catch(() => undefined)
        : undefined
  );
}

let shared: BridgeClient | undefined;
export function bridgeClient(): BridgeClient {
  shared ??= bridgeClientFor({
    hostname: window.location.hostname,
    desktopApp: isTauri(),
  });
  return shared;
}

/** The cloud copy of the signed-in person's lists, from every computer. */
const cloudSessions = {
  list: () =>
    fetchWithToken<{ sessions: CloudSession[] }>(
      `${SERVER_HOSTS['agent-harness']}/terminal-sessions`
    ),
  replace: (computer: string, sessions: TerminalSession[]) =>
    fetchWithToken(`${SERVER_HOSTS['agent-harness']}/terminal-sessions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ computer, sessions: toCloud(sessions) }),
    }),
};

/**
 * The sessions on this Mac, refreshed while mounted. With the bridge up the
 * list is sent to the cloud, so every device sees it; without it the cloud
 * copy shows, and offline the copy last saved here.
 */
export function createTerminalSessionList(client = bridgeClient()) {
  const [sessions, setSessions] = createSignal<TerminalSession[]>([]);
  const [available, setAvailable] = createSignal(false);
  const [from, setFrom] = createSignal<ListSource>('mac');
  let stopped = false;
  const send = createCloudSender(async (next) =>
    (await cloudSessions.replace(computerName(localStorage), next)).isOk()
  );
  const save = createCacheWriter(localStorage);
  const load = async () => {
    const mac = await client.list();
    if (stopped) return;
    if (mac) {
      save(mac);
      fireAndForget(send(mac), 'terminal-sessions.cloud-send');
    }
    const cloud = mac
      ? undefined
      : (await cloudSessions.list()).match(
          (r) => fromCloud(r.sessions),
          () => undefined
        );
    if (stopped) return;
    const picked = pickSessions(mac, cloud, readCache(localStorage));
    setAvailable(picked !== undefined);
    setSessions(picked?.sessions ?? []);
    setFrom(picked?.from ?? 'mac');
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
  return { sessions, available, from };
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
