import { SERVER_HOSTS } from '@core/constant/servers';
import { throwOnErr } from '@core/util/result';
import { queryClient } from '@queries/client';
import { fetchWithAuth } from '@service-auth/fetch';
import { useMutation, useQuery } from '@tanstack/solid-query';
import {
  confirmPollMs,
  type DeliveryFile,
  type OrderDetail,
  type OrderQuote,
  type OrderStatus,
  type OrderView,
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

/** The package and script length to price. */
export interface QuoteArgs {
  storeSlug: string;
  listingSlug: string;
  packageKey: string;
  words: number | null;
}

export const ordersApi = {
  quote: (args: QuoteArgs) => {
    const search = new URLSearchParams({
      storeSlug: args.storeSlug,
      listingSlug: args.listingSlug,
      packageKey: args.packageKey,
    });
    if (args.words !== null) search.set('words', String(args.words));
    return fetchWithAuth<OrderQuote>(
      `${AUTH_HOST}/user/orders/quote?${search.toString()}`
    );
  },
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
  /** The buyer's requirements; the delivery clock starts. */
  requirements: (id: string, body: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/requirements`, {
      body,
    }),
  /** The seller reminds the buyer to send the requirements (once). */
  remind: (id: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/remind`, {}),
  /** The seller asks the buyer for a later delivery date. */
  requestExtension: (id: string, dueAt: string, reason: string) =>
    post<OrderDetail>(`/user/orders/${encodeURIComponent(id)}/extension`, {
      dueAt,
      reason,
    }),
  /** The buyer accepts or declines the pending request for more time. */
  decideExtension: (id: string, accept: boolean) =>
    post<OrderDetail>(
      `/user/orders/${encodeURIComponent(id)}/extension/${accept ? 'accept' : 'decline'}`,
      {}
    ),
  /** The seller starts without the requirements; the clock starts. */
  skipRequirements: (id: string) =>
    post<OrderDetail>(
      `/user/orders/${encodeURIComponent(id)}/requirements/skip`,
      {}
    ),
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

/**
 * One order. `confirming`: the buyer is back from PayPal, so an order still
 * awaiting payment is reread until PayPal's confirmation lands.
 */
const orderPollOptions = (id: string, confirming: boolean) => ({
  ...orderQueryOptions(id),
  refetchInterval: (query: { state: { data?: OrderDetail } }) =>
    confirmPollMs(query.state.data?.status, confirming),
});

export function useOrderQuery(id: () => string, confirming?: () => boolean) {
  return useQuery(() => orderPollOptions(id(), confirming?.() ?? false));
}

/** The server's price for a package (`null` args: nothing picked yet). */
const quoteOptions = (current: QuoteArgs | null) => ({
  queryKey: orderKeys.quote(
    current ?? { storeSlug: '', listingSlug: '', packageKey: '', words: null }
  ).queryKey,
  queryFn: () => throwOnErr(() => ordersApi.quote(current as QuoteArgs)),
  enabled: current !== null,
  throwOnError: false,
  placeholderData: (previous: OrderQuote | undefined) => previous,
});

export function useQuoteQuery(args: () => QuoteArgs | null) {
  return useQuery(() => quoteOptions(args()));
}

/** Store a fresh order view and drop the list so it refetches. */
/** Reread one order and the list (after a change made elsewhere). */
export function refreshOrder(id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: orderKeys.detail(id).queryKey }),
    queryClient.invalidateQueries({ queryKey: orderKeys.list.queryKey }),
  ]);
}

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

/** The order a task carries, from the caller's orders (sellers see task ids). */
export function useTaskOrder(taskId: () => string | undefined) {
  const orders = useOrdersQuery();
  return () => {
    const id = taskId();
    if (!id) return undefined;
    return orders.data?.find((order) => order.taskId === id);
  };
}
