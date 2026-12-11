import { throwOnErr } from '@core/util/result';
import { authServiceClient } from '@service-auth/client';
import { keepPreviousData, useQuery } from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { staffAdminKeys } from './keys';

/** Up to `limit` people matching `query` (email or name). Admin panel only. */
export function useAdminUsersQuery(
  query: Accessor<string>,
  limit: Accessor<number>
) {
  return useQuery(() => ({
    queryKey: staffAdminKeys.users(query(), limit()).queryKey,
    queryFn: () =>
      throwOnErr(() =>
        authServiceClient.getAdminUsers({ q: query(), limit: limit() })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  }));
}

/** AI usage and cost for the costliest `limit` people over `days`. Admin panel only. */
export function useAdminAiUsageQuery(
  days: Accessor<number>,
  limit: Accessor<number>
) {
  return useQuery(() => ({
    queryKey: staffAdminKeys.aiUsage(days(), limit()).queryKey,
    queryFn: () =>
      throwOnErr(() =>
        authServiceClient.getAdminAiUsage({ days: days(), limit: limit() })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  }));
}

/** Up to `limit` PayPal subscriptions, newest first. Admin panel only. */
export function useAdminPaypalSubscriptionsQuery(limit: Accessor<number>) {
  return useQuery(() => ({
    queryKey: staffAdminKeys.paypalSubscriptions(limit()).queryKey,
    queryFn: () =>
      throwOnErr(() =>
        authServiceClient.getAdminPaypalSubscriptions({ limit: limit() })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  }));
}
