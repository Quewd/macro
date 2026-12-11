import { throwOnErr } from '@core/util/result';
import { authServiceClient } from '@service-auth/client';
import { keepPreviousData, useQuery } from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { staffAdminKeys } from './keys';

/** People matching `query` (email or name). Admin panel only. */
export function useAdminUsersQuery(query: Accessor<string>) {
  return useQuery(() => ({
    queryKey: staffAdminKeys.users(query()).queryKey,
    queryFn: () =>
      throwOnErr(() => authServiceClient.getAdminUsers({ q: query() })),
    placeholderData: keepPreviousData,
    retry: false,
  }));
}

/** AI usage and cost per person over `days`. Admin panel only. */
export function useAdminAiUsageQuery(days: Accessor<number>) {
  return useQuery(() => ({
    queryKey: staffAdminKeys.aiUsage(days()).queryKey,
    queryFn: () =>
      throwOnErr(() => authServiceClient.getAdminAiUsage({ days: days() })),
    placeholderData: keepPreviousData,
    retry: false,
  }));
}

/** PayPal subscriptions, newest first. Admin panel only. */
export function useAdminPaypalSubscriptionsQuery() {
  return useQuery(() => ({
    queryKey: staffAdminKeys.paypalSubscriptions.queryKey,
    queryFn: () =>
      throwOnErr(() => authServiceClient.getAdminPaypalSubscriptions()),
    retry: false,
  }));
}
