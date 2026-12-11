/** Types for the staff-only `/admin` endpoints (crates/staff_admin). */

import type { UserQuota } from './generated/schemas';

export type AdminUser = {
  id: string;
  email: string;
  name: string | null;
  roles: string[];
  team: string | null;
  teamRole: string | null;
  /** Free-plan usage; null when the quota is lifted. */
  quota: UserQuota | null;
  createdAt: string | null;
  lastSeenAt: string | null;
  deactivatedAt: string | null;
};

/** One page of people plus how many match the search in all. */
export type AdminUsers = { users: AdminUser[]; total: number };

export type AiUsageSummary = {
  userId: string;
  email: string | null;
  completions: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Calls with no recorded price, left out of `costUsd`. */
  unpriced: number;
  lastUsedAt: string;
};

/** The costliest people plus totals across everyone in the window. */
export type AdminAiUsage = {
  days: number;
  usage: AiUsageSummary[];
  people: number;
  costUsd: number;
  unpriced: number;
};

export type AdminPaypalSubscription = {
  id: string;
  userId: string;
  email: string | null;
  planId: string;
  /** Plan name from the billing config; null for an id it does not know. */
  planName: string | null;
  status: string;
  quantity: number;
  forTeam: boolean;
  team: string | null;
  nextBillingTime: string | null;
  accessUntil: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminPaypalSubscriptions = {
  subscriptions: AdminPaypalSubscription[];
  total: number;
};
