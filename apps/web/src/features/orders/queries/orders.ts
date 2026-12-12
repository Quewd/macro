import { SERVER_HOSTS } from '@core/constant/servers';
import { throwOnErr } from '@core/util/result';
import { queryClient } from '@queries/client';
import { fetchWithAuth } from '@service-auth/fetch';
import { useMutation, useQuery } from '@tanstack/solid-query';
import type {
  DeliveryFile,
  OrderDetail,
  OrderStatus,
  OrderView,
} from '../core/orders-model';
import { orderKeys } from './keys';

const AUTH_HOST = SERVER_HOSTS['auth-service'];

const post = <T extends object>(path: string, body: unknown) =>
  fetchWithAuth<T>(`${AUTH_HOST}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

/** What the buyer picked on the listing; the server sets the price. */
export interface CheckoutArgs {
  storeSlug: string;
  listingSlug: string;
  packageKey: string;
  words: number | null;
  brief: string;
  /** This page; PayPal returns the buyer to its origin. */
  returnUrl: string;
}

export const ordersApi = {
  list: () =>
    fetchWithAuth<{ orders: OrderView[] }>(`${AUTH_HOST}/user/orders`),
  get: (id: string) =>
    fetchWithAuth<OrderDetail>(
      `${AUTH_HOST}/user/orders/${encodeURIComponent(id)}`
    ),
  checkout: (args: CheckoutArgs) =>
    post<{ orderId: string; approveUrl: string }>('/user/orders', {
      ...args,
      words: args.words ?? undefined,
    }),
  pay: (id: string) =>
    post<{ status: OrderStatus }>(
      `/user/orders/${encodeURIComponent(id)}/pay`,
      {}
    ),
  resume: (id: string) =>
    post<{ approveUrl: string }>(
      `/user/orders/${encodeURIComponent(id)}/resume`,
      {}
    ),
  message: (id: string, body: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/messages`, {
      body,
    }),
  deliver: (id: string, message: string, files: DeliveryFile[]) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/deliveries`, {
      message,
      files,
    }),
  revision: (id: string, body: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/revisions`, {
      body,
    }),
  accept: (id: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/accept`, {}),
  cancel: (id: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/cancel`, {}),
};

export const ordersListQueryOptions = () => ({
  queryKey: orderKeys.list.queryKey,
  queryFn: async () => (await throwOnErr(ordersApi.list)).orders,
  throwOnError: false,
});

export const orderQueryOptions = (id: string) => ({
  queryKey: orderKeys.detail(id).queryKey,
  queryFn: () => throwOnErr(() => ordersApi.get(id)),
  throwOnError: false,
  retry: 1,
});

export function useOrdersQuery() {
  return useQuery(ordersListQueryOptions);
}

export function useOrderQuery(id: () => string) {
  return useQuery(() => orderQueryOptions(id()));
}

/** Store a fresh order view and drop the list so it refetches. */
function settle(detail: OrderDetail) {
  queryClient.setQueryData(orderKeys.detail(detail.id).queryKey, detail);
  return queryClient.invalidateQueries({ queryKey: orderKeys.list.queryKey });
}

export function useCheckoutMutation() {
  return useMutation(() => ({
    mutationFn: (args: CheckoutArgs) =>
      throwOnErr(() => ordersApi.checkout(args)),
  }));
}

/** One step on an order (message, deliver, revise, accept, cancel). */
export function useOrderStepMutation() {
  return useMutation(() => ({
    mutationFn: (step: () => ReturnType<typeof ordersApi.accept>) =>
      throwOnErr(step),
    onSuccess: settle,
  }));
}

/** Back from PayPal: capture now, then reread the order. */
export function usePayMutation() {
  return useMutation(() => ({
    mutationFn: (id: string) => throwOnErr(() => ordersApi.pay(id)),
    onSettled: (_data, _error, id) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: orderKeys.detail(id).queryKey,
        }),
        queryClient.invalidateQueries({ queryKey: orderKeys.list.queryKey }),
      ]),
  }));
}

/** An unpaid order: PayPal's page to finish paying. */
export function useResumeMutation() {
  return useMutation(() => ({
    mutationFn: (id: string) => throwOnErr(() => ordersApi.resume(id)),
  }));
}
