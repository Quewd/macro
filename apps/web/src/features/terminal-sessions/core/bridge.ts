/**
 * Claude Code and Codex sessions on this Mac, from the local read-only
 * `quewd-session-bridge` (crates/terminal_sessions). Absent bridge = no rows.
 */

import { t } from '@app/lib/i18n';
import { fromPromise } from 'neverthrow';
import { match } from 'ts-pattern';

export const BRIDGE_ORIGIN = 'http://127.0.0.1:47616';

/** Gives the caller's Quewd token; the bridge lets in only Quewd. */
export type TokenSource = () => Promise<string | undefined>;

export type TerminalSource = 'claudeCode' | 'codex';
export type StartedIn = 'terminal' | 'claude-app' | 'codex-app' | 'program';

export type TerminalSession = {
  source: TerminalSource;
  id: string;
  title: string;
  project: string;
  cwd: string;
  startedIn: StartedIn;
  lastActivityMs: number;
  working: boolean;
  /** Still open in a terminal on this Mac. */
  alive: boolean;
};

/** A Quewd helper paired on this Mac, and what it runs. */
export type ComputerHelper = {
  harnessId: string;
  runs: TerminalSource | 'hermes';
};

export type TerminalItem =
  | { kind: 'user'; text: string; at?: string | null }
  | { kind: 'assistant'; text: string; at?: string | null }
  | {
      kind: 'toolCall';
      id: string;
      name: string;
      summary: string;
      files: string[];
      at?: string | null;
    }
  | TerminalToolResult;

export type TerminalPage = {
  session: TerminalSession;
  items: TerminalItem[];
  files: string[];
  nextOffset: number;
  /** The transcript was replaced; this page starts again from the top. */
  reset?: boolean;
};

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The route segment the bridge names each source by. */
/** A Hermes conversation (iMessage, Telegram, its own terminal, ...). */
export type HermesConversation = {
  key: string;
  platform: string;
  name: string;
  updatedAt?: string | null;
};

/** One message in a Hermes conversation. */
export type HermesMessage = {
  role: string;
  text: string;
  at?: string | null;
};

/** A Hermes conversation's title: its name, else where it happens. */
export function hermesTitle(conversation: HermesConversation): string {
  return conversation.name === conversation.platform
    ? hermesPlatformLabel(conversation.platform)
    : conversation.name;
}

/** How a Hermes platform is named in the list. */
export function hermesPlatformLabel(platform: string): string {
  return match(platform)
    .with('tui', 'local', () => t('agentWork.hermesOnThisMac'))
    .with('photon', 'imessage', () => t('agentWork.hermesIMessage'))
    .otherwise((other) => other.charAt(0).toUpperCase() + other.slice(1));
}

export function sourceSegment(source: TerminalSource): string {
  return source === 'claudeCode' ? 'claude-code' : 'codex';
}

export function createBridgeClient(
  fetchFn: Fetch,
  token: TokenSource,
  origin = BRIDGE_ORIGIN
) {
  // The bridge is a loopback process, not a Quewd service, so it has no
  // service client; a failed call (bridge not running: web build, other
  // machines, signed out) shows nothing.
  const call = async <T>(
    path: string,
    payload?: unknown
  ): Promise<T | undefined> => {
    const bearer = await fromPromise(token(), () => 'no-token' as const);
    if (bearer.isErr() || !bearer.value) return undefined;
    const headers: Record<string, string> = {
      authorization: `Bearer ${bearer.value}`,
    };
    const init: RequestInit =
      payload === undefined
        ? { headers }
        : {
            method: 'POST',
            headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          };
    const response = await fromPromise(
      fetchFn(`${origin}${path}`, init),
      () => 'unreachable' as const
    );
    if (response.isErr() || !response.value.ok) return undefined;
    const answer = await fromPromise(
      response.value.json() as Promise<T>,
      () => 'unreadable' as const
    );
    return answer.isOk() ? answer.value : undefined;
  };
  return {
    async list(): Promise<TerminalSession[] | undefined> {
      return (await call<{ sessions: TerminalSession[] }>('/sessions'))
        ?.sessions;
    },
    read(
      source: TerminalSource,
      id: string,
      after: number
    ): Promise<TerminalPage | undefined> {
      return call<TerminalPage>(
        `/sessions/${sourceSegment(source)}/${encodeURIComponent(id)}?after=${after}`
      );
    },
    async hermesConversations(): Promise<HermesConversation[] | undefined> {
      return (
        await call<{ conversations: HermesConversation[] }>(
          '/hermes/conversations'
        )
      )?.conversations;
    },
    async hermesMessages(key: string): Promise<HermesMessage[] | undefined> {
      return (
        await call<{ messages: HermesMessage[] }>(
          `/hermes/messages?key=${encodeURIComponent(key)}`
        )
      )?.messages;
    },
    /** Replies in a Hermes conversation, on the channel Hermes lists for it. */
    async hermesSend(key: string, text: string): Promise<boolean> {
      const sent = await call<{ sent: boolean }>('/hermes/send', { key, text });
      return sent?.sent === true;
    },
    /** Any Hermes tool by name, with Hermes' own arguments. */
    hermesTool<T = unknown>(name: string, args: object = {}) {
      return call<T>(`/hermes/tools/${encodeURIComponent(name)}`, args);
    },
    /** The Quewd helpers paired on this Mac. */
    async computer(): Promise<ComputerHelper[] | undefined> {
      return (await call<{ helpers: ComputerHelper[] }>('/computer'))?.helpers;
    },
  };
}

export type BridgeClient = ReturnType<typeof createBridgeClient>;

/** A mirror built up from successive pages. */
export type Mirror = {
  items: TerminalItem[];
  files: string[];
  offset: number;
};

export const EMPTY_MIRROR: Mirror = { items: [], files: [], offset: 0 };

/** Adds a page to the mirror. A page that starts from 0 replaces it. */
export function appendPage(
  mirror: Mirror,
  page: TerminalPage,
  requestedOffset: number
): Mirror {
  if (requestedOffset !== mirror.offset) return mirror;
  const base = requestedOffset === 0 || page.reset ? EMPTY_MIRROR : mirror;
  const files = [...base.files];
  for (const file of page.files) if (!files.includes(file)) files.push(file);
  return {
    items: [...base.items, ...page.items],
    files,
    offset: page.nextOffset,
  };
}

/** Sessions to show in the list: most recent first, `limit` of them. */
export function visibleSessions(
  sessions: TerminalSession[],
  limit: number
): TerminalSession[] {
  return [...sessions]
    .sort((a, b) => b.lastActivityMs - a.lastActivityMs)
    .slice(0, limit);
}

export function agentName(session: TerminalSession): string {
  return session.source === 'claudeCode' ? 'Claude Code' : 'Codex';
}

export function startedInLabel(session: TerminalSession): string {
  const agent = agentName(session);
  return match(session.startedIn)
    .with('terminal', () => t('agentWork.startedInTerminal', { agent }))
    .with('claude-app', () => t('agentWork.startedInClaudeApp'))
    .with('codex-app', () => t('agentWork.startedInCodexApp'))
    .with('program', () => agent)
    .exhaustive(() => agent);
}

/** Tool results answer the call with the same id. */
export type TerminalToolResult = {
  kind: 'toolResult';
  id: string;
  text: string;
  isError: boolean;
};

export function resultFor(
  items: TerminalItem[],
  callId: string
): TerminalToolResult | undefined {
  return items.find(
    (item): item is TerminalToolResult =>
      item.kind === 'toolResult' && item.id === callId
  );
}
