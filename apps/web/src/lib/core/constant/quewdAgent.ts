/**
 * Identity for the first-party "Quewd" system bot. Mirrors
 * `bot_id::MACRO_AI_BOT_ID` on the backend. Quewd is a global system bot
 * available in every channel; mentioning it triggers an AI reply in a thread.
 */
export const MACRO_AGENT_BOT_ID = '00000000-0000-0000-0000-00000000a1a1';

/**
 * Canonical principal id for Quewd, matching the `bot|<uuid>` form used for
 * bot senders and participants everywhere else. New mentions must always use
 * this form; the bare UUID is only accepted for historical content.
 */
export const QUEWD_AGENT_PRINCIPAL_ID = `bot|${MACRO_AGENT_BOT_ID}`;

/** Display name for Quewd. */
export const MACRO_AGENT_NAME = 'iQ';

/** Names the server may still store for the first-party agent. */
const LEGACY_AGENT_NAMES = new Set(['Quewd', 'Quewd agent', 'Macro']);

/**
 * The agent's name as the app shows it: the first-party agent is "iQ"
 * everywhere, whatever name a notification or bot row carries for it.
 */
export function agentDisplayName<T extends string | undefined>(name: T): T {
  return (
    name !== undefined && LEGACY_AGENT_NAMES.has(name) ? MACRO_AGENT_NAME : name
  ) as T;
}

/**
 * User-facing name for Quewd's built-in harness (`in-memory` / `macro-inmem`).
 * Wire slugs stay as they are; this is only what the UI prints.
 */
export const QUEWD_HARNESS_NAME = 'iQ';

/** Handle used to find Quewd in the mention typeahead (`@q`). Old `@macro` mentions are stored by id, so they still resolve. */
export const QUEWD_AGENT_HANDLE = 'q';

/** The previous handle; typing `@macro` still finds Quewd in the mention menu. */
export const LEGACY_QUEWD_AGENT_HANDLE = 'macro';

/**
 * Whether an id refers to the Quewd bot. Accepts both the bare UUID and
 * the `bot|<uuid>` participant/sender form.
 */
export function isQuewdAgentId(id: string | undefined): boolean {
  if (!id) return false;
  const bare = id.startsWith('bot|') ? id.slice('bot|'.length) : id;
  return bare === MACRO_AGENT_BOT_ID;
}

/**
 * Whether an id is a bot principal: the canonical `bot|<uuid>` form used for
 * bot senders, participants, and mentions, or the Quewd bot's bare UUID
 * (accepted for historical content only).
 */
export function isBotPrincipalId(id: string | undefined): boolean {
  return id?.startsWith('bot|') === true || isQuewdAgentId(id);
}
