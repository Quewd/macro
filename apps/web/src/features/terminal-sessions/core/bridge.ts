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

export type TerminalSource =
  | 'claudeCode'
  | 'codex'
  | 'grok'
  | 'chatGpt'
  | 'claudeAi'
  | 'grokChat';

/** Chats read from an assistant's data export: kept on this Mac only. */
export const IMPORTED_SOURCES: readonly TerminalSource[] = [
  'chatGpt',
  'claudeAi',
  'grokChat',
];
export type StartedIn =
  | 'terminal'
  | 'claude-app'
  | 'codex-app'
  | 'grok-app'
  | 'chatgpt'
  | 'claude-ai'
  | 'grok-chat'
  | 'program';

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
  /** Set when the session is on another computer, known from the cloud copy. */
  computer?: string;
};

/** Where a Hermes reply went. */
export type HermesSent = { target: string; chatType: string };

/** How a Hermes reply ended. */
export type HermesSendResult =
  | ({ kind: 'sent' } & HermesSent)
  | { kind: 'unknown' }
  | { kind: 'failed' };

/** One line of the bridge's send audit log (the text is only hashed). */
export type HermesSendRecord = {
  atMs: number;
  userId: string;
  agent?: string | null;
  conversation: string;
  target?: string | null;
  textSha256: string;
  outcome: 'sent' | 'unknown' | 'refused' | 'rate-limited';
};

/** The bridge's answer when a send may have gone out. */
const GATEWAY_TIMEOUT = 504;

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
  return match(source)
    .with('claudeCode', () => 'claude-code')
    .with('codex', () => 'codex')
    .with('grok', () => 'grok')
    .with('chatGpt', () => 'chatgpt')
    .with('claudeAi', () => 'claude-ai')
    .with('grokChat', () => 'grok-chat')
    .exhaustive();
}

export function createBridgeClient(
  fetchFn: Fetch,
  token: TokenSource,
  origin = BRIDGE_ORIGIN
) {
  // The bridge is a loopback process, not a Quewd service, so it has no
  // service client; a failed call (bridge not running: web build, other
  // machines, signed out) shows nothing.
  const send = async (
    path: string,
    payload?: unknown
  ): Promise<Response | undefined> => {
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
    return response.isOk() ? response.value : undefined;
  };
  const read = async <T>(
    response: Response | undefined
  ): Promise<T | undefined> => {
    if (!response?.ok) return undefined;
    const answer = await fromPromise(
      response.json() as Promise<T>,
      () => 'unreadable' as const
    );
    return answer.isOk() ? answer.value : undefined;
  };
  const call = async <T>(
    path: string,
    payload?: unknown
  ): Promise<T | undefined> => read<T>(await send(path, payload));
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
    /**
     * Replies in a Hermes conversation, on the one channel Hermes lists for
     * it. `unknown`: Hermes took it but never answered, so it may have gone
     * out; never resend without checking the conversation.
     */
    async hermesSend(key: string, text: string): Promise<HermesSendResult> {
      const response = await send('/hermes/send', { key, text });
      if (response?.status === GATEWAY_TIMEOUT) return { kind: 'unknown' };
      const sent = await read<HermesSent>(response);
      return sent ? { kind: 'sent', ...sent } : { kind: 'failed' };
    },
    /** Every reply sent through the bridge, newest last. */
    async hermesSends(): Promise<HermesSendRecord[] | undefined> {
      return call<HermesSendRecord[]>('/hermes/sends');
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

/**
 * Sessions to show in the list, most recent first: the `limit` newest, plus
 * every session still open in a terminal or working, however old.
 */
export function visibleSessions(
  sessions: TerminalSession[],
  limit: number
): TerminalSession[] {
  return [...sessions]
    .sort((a, b) => b.lastActivityMs - a.lastActivityMs)
    .filter((s, index) => index < limit || s.alive || s.working);
}

/**
 * The Terminal command that reopens `session` where it ran: `claude --resume`
 * or `codex resume`, from its own folder (single-quoted for the shell).
 */
export function resumeCommand(
  session: Pick<TerminalSession, 'source' | 'id' | 'cwd'>
): string | undefined {
  const folder = `'${session.cwd.replaceAll("'", "'\\''")}'`;
  const resume = match(session.source)
    .with('claudeCode', () => `claude --resume ${session.id}`)
    .with('codex', () => `codex resume ${session.id}`)
    .with('grok', 'chatGpt', 'claudeAi', 'grokChat', () => undefined)
    .exhaustive();
  return resume && `cd ${folder} && ${resume}`;
}

export function agentName(session: TerminalSession): string {
  return match(session.source)
    .with('claudeCode', () => 'Claude Code')
    .with('codex', () => 'Codex')
    .with('grok', 'grokChat', () => 'Grok')
    .with('chatGpt', () => 'ChatGPT')
    .with('claudeAi', () => 'Claude')
    .exhaustive();
}

export function startedInLabel(session: TerminalSession): string {
  const agent = agentName(session);
  return match(session.startedIn)
    .with('terminal', () => t('agentWork.startedInTerminal', { agent }))
    .with('claude-app', () => t('agentWork.startedInClaudeApp'))
    .with('codex-app', () => t('agentWork.startedInCodexApp'))
    .with('grok-app', 'chatgpt', 'claude-ai', 'grok-chat', () => agent)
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
