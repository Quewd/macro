import { fireAndForget } from '@core/util/fireAndForget';
import {
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from 'solid-js';
import {
  appendPage,
  type BridgeClient,
  createBridgeClient,
  EMPTY_MIRROR,
  type Mirror,
  type TerminalSession,
} from './bridge';

const LIST_EVERY_MS = 5000;
const TAIL_EVERY_MS = 2000;

let shared: BridgeClient | undefined;
export function bridgeClient(): BridgeClient {
  shared ??= createBridgeClient((url, init) => fetch(url, init));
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
  const [latest, setLatest] = createSignal<TerminalSession>(
    untrack(session)
  );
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
