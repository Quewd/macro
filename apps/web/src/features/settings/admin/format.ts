import type { AdminUser } from '@service-auth/admin-types';

/** Dollar amount; tiny non-zero costs read "<$0.01" instead of "$0.00". */
export function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) return '<$0.01';
  return `$${amount.toFixed(2)}`;
}

/** Compact count: 950, 1.2k, 3M. */
export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${oneDecimal(n / 1000)}k`;
  return `${oneDecimal(n / 1_000_000)}M`;
}

function oneDecimal(n: number): string {
  const fixed = n.toFixed(1);
  return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
}

/** Free-plan quota as "3/10 docs · 7/10 AI", or "Unlimited" when lifted. */
export function quotaLabel(user: Pick<AdminUser, 'quota'>): string {
  const q = user.quota;
  if (!q) return 'Unlimited';
  return `${q.documents}/${q.max_documents} docs · ${q.ai_chat_messages}/${q.max_ai_chat_messages} AI`;
}

/** True when the free quota is used up on either count. */
export function quotaReached(user: Pick<AdminUser, 'quota'>): boolean {
  const q = user.quota;
  if (!q) return false;
  return (
    q.documents >= q.max_documents ||
    q.ai_chat_messages >= q.max_ai_chat_messages
  );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long ago `iso` was, relative to `now`: "just now", "5m ago", "3h ago", "12d ago". */
export function ago(iso: string, now: number): string {
  const elapsed = Math.max(0, now - Date.parse(iso));
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h ago`;
  return `${Math.floor(elapsed / DAY)}d ago`;
}

export type SignInStatus = {
  label: string;
  tone: 'active' | 'idle' | 'off';
};

/**
 * Sign-in status from the last time a signed-in client was connected. The
 * gateway refreshes it hourly while connected, so within two hours is "Active".
 */
export function signInStatus(
  user: Pick<AdminUser, 'lastSeenAt' | 'deactivatedAt'>,
  now: number
): SignInStatus {
  if (user.deactivatedAt) return { label: 'Deactivated', tone: 'off' };
  if (!user.lastSeenAt) return { label: 'Never seen', tone: 'off' };
  if (now - Date.parse(user.lastSeenAt) < 2 * HOUR) {
    return { label: 'Active', tone: 'active' };
  }
  return { label: `Seen ${ago(user.lastSeenAt, now)}`, tone: 'idle' };
}

export type FlagRow = {
  name: string;
  key: string | null;
  /**
   * Who decides the value: PostHog, an env var or code default overriding a
   * PostHog flag (`Override`), or a build-time env flag (`Env`).
   */
  source: 'PostHog' | 'Override' | 'Env';
  /** `undefined` while PostHog has not answered yet. */
  enabled: boolean | undefined;
};

type RemoteFlagLike = { key: string; override: boolean | undefined };

export type AnyFlag =
  | { key: string; override: boolean | undefined }
  | { enabled: boolean };

function isFlag(value: unknown): value is AnyFlag {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.key === 'string' && 'override' in v) return true;
  return Object.keys(v).length === 1 && typeof v.enabled === 'boolean';
}

function flagRow(
  name: string,
  flag: AnyFlag,
  posthogAnswer: (key: string) => boolean | undefined
): FlagRow {
  if (!('key' in flag)) {
    return { name, key: null, source: 'Env', enabled: flag.enabled };
  }
  const remote: RemoteFlagLike = flag;
  if (remote.override !== undefined) {
    return {
      name,
      key: remote.key,
      source: 'Override',
      enabled: remote.override,
    };
  }
  return {
    name,
    key: remote.key,
    source: 'PostHog',
    enabled: posthogAnswer(remote.key),
  };
}

/**
 * Every flag exported by the feature flag module, sorted by name. An override
 * (env var or code default) wins over PostHog, as in `isFeatureEnabled`;
 * otherwise the value is `posthogAnswer`, `undefined` until PostHog answers.
 */
export function listFlags(
  module: Record<string, unknown>,
  posthogAnswer: (key: string) => boolean | undefined
): FlagRow[] {
  return Object.entries(module)
    .filter((entry): entry is [string, AnyFlag] => isFlag(entry[1]))
    .map(([name, flag]) => flagRow(name, flag, posthogAnswer))
    .sort((a, b) => a.name.localeCompare(b.name));
}
