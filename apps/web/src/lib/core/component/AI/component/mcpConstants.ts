import {
  QUEWD_HOSTED_BACKEND_ORIGIN,
  SERVER_HOSTS,
  usesLocalStackProxy,
} from '@core/constant/servers';
import { fireAndForget } from '@core/util/fireAndForget';
import { type Accessor, createMemo, createSignal } from 'solid-js';

/** The name an MCP client files the server under. */
export const MCP_SERVER_NAME = 'quewd';

/**
 * A stack serves its MCP server on the backend origin: `/mcp` is the
 * service (sign-in, metadata) and `/mcp/mcp` the endpoint a client connects to.
 */
export function localStackMcpUrl(backendServiceUrl: string): string {
  return `${new URL(backendServiceUrl).origin}/mcp/mcp`;
}

/** The MCP endpoint of the backend this app talks to. */
export function mcpServerUrl(): string {
  return usesLocalStackProxy()
    ? localStackMcpUrl(SERVER_HOSTS['agent-harness'])
    : localStackMcpUrl(QUEWD_HOSTED_BACKEND_ORIGIN);
}

export type McpSetup = {
  url: string;
  config: string;
  cliCommands: { key: string; label: string; command: string; note?: string }[];
};

/**
 * A local stack's HTTPS certificate comes from its own authority
 * (`infra/local/certs/ca.pem`), which Claude Code only accepts when told to.
 */
export const LOCAL_STACK_CLAUDE_NOTE =
  'Local stack: start Claude Code with NODE_EXTRA_CA_CERTS=<this repo>/infra/local/certs/ca.pem so it trusts the local certificate.';

/** Everything the setup cards show for one server URL. */
export function mcpSetup(url: string, localStack = false): McpSetup {
  return {
    url,
    config: JSON.stringify(
      { mcpServers: { [MCP_SERVER_NAME]: { type: 'http', url } } },
      null,
      2
    ),
    cliCommands: [
      {
        key: 'claude-cli',
        label: 'Claude Code',
        command: `claude mcp add --transport http ${MCP_SERVER_NAME} ${url}`,
        ...(localStack ? { note: LOCAL_STACK_CLAUDE_NOTE } : {}),
      },
      {
        key: 'codex-cli',
        label: 'Codex CLI',
        command: `codex mcp add ${MCP_SERVER_NAME} --url ${url}`,
      },
    ],
  };
}

/**
 * A local stack signs clients in for the address it was started under, which
 * can differ from the one this window uses (a machine name instead of
 * localhost). Its own metadata names that address; a client has to be given it.
 */
async function advertisedLocalMcpUrl(): Promise<string | undefined> {
  const origin = new URL(SERVER_HOSTS['agent-harness']).origin;
  try {
    const response = await fetch(
      `${origin}/mcp/.well-known/oauth-protected-resource`
    );
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    const resource = (body as { resource?: unknown } | null)?.resource;
    return typeof resource === 'string' ? resource : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Only a stack started on this machine has its own certificate authority and
 * signs clients in for its own address. A release build (quewd.com, the desktop
 * app) talks to a hosted backend with a public certificate and a fixed address.
 */
function isLocalDevStack(): boolean {
  return import.meta.env.VITE_LOCAL_STACK === 'true' && usesLocalStackProxy();
}

/** The setup shown on the MCP server page, for this app's own backend. */
export function createMcpSetup(): Accessor<McpSetup> {
  const [url, setUrl] = createSignal(mcpServerUrl());
  if (isLocalDevStack()) {
    fireAndForget(
      (async () => {
        const advertised = await advertisedLocalMcpUrl();
        if (advertised) setUrl(advertised);
      })(),
      'mcp-setup-url'
    );
  }
  return createMemo(() => mcpSetup(url(), isLocalDevStack()));
}

export const WEB_CLIENTS = [
  {
    key: 'claude-web',
    label: 'Claude.ai',
    hint: 'Settings → Connectors → Add custom connector',
  },
  {
    key: 'chatgpt-web',
    label: 'ChatGPT',
    hint: 'Settings → Apps → Advanced settings → enable Developer mode, then Create App',
  },
] as const;
