import { throwOnErr } from '@core/util/result';
import { authServiceClient } from '@service-auth/client';
import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { staffAdminKeys } from './keys';

const adminUsersOptions = (q: string, limit: number) =>
  queryOptions({
    queryKey: staffAdminKeys.users(q, limit).queryKey,
    queryFn: () =>
      throwOnErr(() => authServiceClient.getAdminUsers({ q, limit })),
    placeholderData: keepPreviousData,
    retry: false,
  });

const adminAiUsageOptions = (days: number, limit: number) =>
  queryOptions({
    queryKey: staffAdminKeys.aiUsage(days, limit).queryKey,
    queryFn: () =>
      throwOnErr(() => authServiceClient.getAdminAiUsage({ days, limit })),
    placeholderData: keepPreviousData,
    retry: false,
  });

const adminPaypalSubscriptionsOptions = (limit: number) =>
  queryOptions({
    queryKey: staffAdminKeys.paypalSubscriptions(limit).queryKey,
    queryFn: () =>
      throwOnErr(() =>
        authServiceClient.getAdminPaypalSubscriptions({ limit })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

/** Up to `limit` people matching `query` (email or name). Admin panel only. */
export function useAdminUsersQuery(
  query: Accessor<string>,
  limit: Accessor<number>
) {
  return useQuery(() => adminUsersOptions(query(), limit()));
}

/** AI usage and cost for the costliest `limit` people over `days`. Admin panel only. */
export function useAdminAiUsageQuery(
  days: Accessor<number>,
  limit: Accessor<number>
) {
  return useQuery(() => adminAiUsageOptions(days(), limit()));
}

/** Up to `limit` PayPal subscriptions, newest first. Admin panel only. */
export function useAdminPaypalSubscriptionsQuery(limit: Accessor<number>) {
  return useQuery(() => adminPaypalSubscriptionsOptions(limit()));
}
