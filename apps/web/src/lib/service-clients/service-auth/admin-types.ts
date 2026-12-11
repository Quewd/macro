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

export type AdminUsers = { users: AdminUser[] };

export type AiUsageSummary = {
  userId: string;
  email: string | null;
  completions: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  lastUsedAt: string;
};

export type AdminAiUsage = { days: number; usage: AiUsageSummary[] };

export type AdminPaypalSubscription = {
  id: string;
  userId: string;
  email: string | null;
  planId: string;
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
};
