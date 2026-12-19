export type Env = 'dev' | 'prod' | 'local';

/** The backend services the SDK talks to. Note `search` and `properties` are
 * served on the storage host, so they point there. */
export type ServiceName =
  | 'agent-harness'
  | 'storage'
  | 'auth'
  | 'email'
  | 'calendar'
  | 'cognition'
  | 'notification'
  | 'properties'
  | 'search'
  | 'scheduled-action'
  | 'static-files'
  | 'connection'
  | 'contacts'
  | 'unfurl';

export const WEB_APP_URLS: Record<Env, string> = {
  dev: 'https://dev.quewd.com',
  // Prod web app is live on quewd.com (matches apps/web `QUEWD_WEB_ORIGIN`).
  // Entity links (`CallRecord.webUrl()` → `/app/call/<id>`, tasks, projects…)
  // are built from this, so a stale `quewd.com` here sent every link an MCP
  // client (ChatGPT) returned to the old domain instead of Quewd.
  prod: 'https://quewd.com',
  local: 'http://localhost:3000',
};

export const HOSTS: Record<Env, Record<ServiceName, string>> = {
  dev: {
    'agent-harness': 'https://dev-gateway.quewd.com/agent-harness',
    storage: 'https://dev-gateway.quewd.com/dss',
    auth: 'https://dev-gateway.quewd.com/auth',
    email: 'https://dev-gateway.quewd.com/email',
    calendar: 'https://dev-gateway.quewd.com/calendar',
    cognition: 'https://dev-gateway.quewd.com/cognition',
    notification: 'https://dev-gateway.quewd.com/notification',
    properties: 'https://dev-gateway.quewd.com/dss',
    search: 'https://dev-gateway.quewd.com/dss',
    'scheduled-action': 'https://dev-gateway.quewd.com/scheduled-action',
    'static-files': 'https://static-file-service-dev.quewd.com',
    connection: 'https://dev-gateway.quewd.com/connection-gateway',
    contacts: 'https://dev-gateway.quewd.com/contacts',
    unfurl: 'https://dev-gateway.quewd.com/unfurl',
  },
  prod: {
    'agent-harness': 'https://gateway.quewd.com/agent-harness',
    storage: 'https://gateway.quewd.com/dss',
    auth: 'https://gateway.quewd.com/auth',
    email: 'https://gateway.quewd.com/email',
    calendar: 'https://gateway.quewd.com/calendar',
    cognition: 'https://gateway.quewd.com/cognition',
    notification: 'https://gateway.quewd.com/notification',
    properties: 'https://gateway.quewd.com/dss',
    search: 'https://gateway.quewd.com/dss',
    'scheduled-action': 'https://gateway.quewd.com/scheduled-action',
    'static-files': 'https://static-file-service.quewd.com',
    connection: 'https://gateway.quewd.com/connection-gateway',
    contacts: 'https://gateway.quewd.com/contacts',
    unfurl: 'https://gateway.quewd.com/unfurl',
  },
  local: {
    'agent-harness': 'http://localhost:8101',
    storage: 'http://localhost:8086',
    auth: 'http://localhost:8080',
    email: 'http://localhost:8087',
    // calendar_service serves its routes under `/calendar` as well as at the
    // root; the `/calendar` segment keeps local paths identical to the
    // gateway's. Mirrors apps/web servers.ts.
    calendar: 'http://localhost:8088/calendar',
    cognition: 'http://localhost:8101/cognition',
    notification: 'http://localhost:8089',
    properties: 'http://localhost:8086',
    search: 'http://localhost:8086',
    'scheduled-action': 'http://localhost:8101/scheduled-action',
    'static-files': 'http://localhost:8100',
    connection: 'http://localhost:8082',
    contacts: 'http://localhost:8083',
    unfurl: 'http://localhost:8095',
  },
};

/** A credential string, or a (possibly async) function that returns one. */
export type TokenSource = string | (() => string | Promise<string>);

/** Access scope for bot-authenticated requests. `user` acts with the
 * requested-as user's access (requires `requestedAs`); `team` acts with the
 * bot's owning team's access (team-owned bots only). */
export type BotScope = 'user' | 'team';

/**
 * How the SDK authenticates with Quewd.
 *
 * A user has exactly one of two credential fields.
 *
 * - `token`: a bearer token, or a `mak_` API key. The SDK picks the header
 *   from the prefix at send time.
 * - `apiKey`: a Settings → API Keys key, always sent as
 *   `x-quewd-user-api-key`. Not prefix-checked, so keys that predate the
 *   `mak_` prefix work here.
 *
 * A bot uses an `mbot_` token as `x-quewd-bot-token` plus
 * `x-quewd-bot-scope`, defaulting to `user` when `requestedAs` is set and
 * `team` otherwise.
 */
export type MacroAuth =
  | { type: 'user'; token: TokenSource; apiKey?: never }
  | { type: 'user'; apiKey: string; token?: never }
  | { type: 'bot'; token: TokenSource; scope?: BotScope };

/** Options passed to `new Quewd(opts)` and stored on `MacroClient`. */
export interface MacroOpts {
  /** Optional generated API operation events; excludes arguments, URLs and response data. */
  onRequest?: (event: import('./utils/activity').RequestActivity) => void;
  /** How to authenticate. Takes precedence over `token`. Falls back to
   * `MACRO_API_KEY` (a user API key or bearer token) or `MACRO_BOT_TOKEN`
   * (bot). */
  auth?: MacroAuth;
  /** Shorthand for `auth: { type: 'user', token }`. Accepts a Settings API
   * key (`mak_…`) or a bearer token. */
  token?: TokenSource;
  /** Which Quewd environment to talk to. Falls back to the MACRO_ENV env
   * var, then `'prod'`. */
  env?: Env;
  /** Override individual service hosts (e.g. point one at localhost). */
  hosts?: Partial<Record<ServiceName, string>>;
  /** Override the web app base URL (e.g. for local frontend dev). Also reads MACRO_WEB_URL. */
  webAppUrl?: string;
  /**
   * Signing secret for verifying incoming persisted-webhook deliveries.
   * Required only for `macro.events.webhook()` / `macro.events.handle()`.
   * SSE via `macro.events.listen()` uses the API token and does not need
   * this. Falls back to MACRO_WEBHOOK_SECRET.
   */
  webhookSecret?: string;
  wsVerify?: string;
  /** User id the bot acts for, sent as `x-quewd-bot-for-macro-user-id` on
   * every request. Bot auth only. Set via `macro.requestedAs(user)` rather
   * than directly. */
  requestedAs?: string;
  /**
   * Send the active OpenTelemetry trace context (`traceparent`, `tracestate`)
   * with every request, through the propagator the process registered, so
   * Quewd's spans for the call join the caller's trace. Off by default: a
   * browser would need the headers allowed cross-origin. A process with no
   * propagator or no active span sends nothing.
   */
  traceContext?: boolean;
}
