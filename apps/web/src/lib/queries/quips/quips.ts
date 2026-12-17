import { throwOnErr } from '@core/util/result';
import { dssFetch } from '@service-storage/client';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { quipsKeys } from './keys';
import type {
  FeedTab,
  Quip,
  QuipPage,
  QuipsProfile,
  QuipThread,
} from './types';

const REFRESH_MS = 30_000;

const get = <T extends Record<string, unknown>>(path: string) =>
  throwOnErr(() => dssFetch<T>(`/quips${path}`, { method: 'GET' }));

const send = <T extends Record<string, unknown>>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown
) =>
  throwOnErr(() =>
    dssFetch<T>(`/quips${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );

const who = (ref: string) => encodeURIComponent(ref);

function pagedOptions(queryKey: readonly unknown[], path: string) {
  return {
    queryKey,
    queryFn: ({ pageParam }: { pageParam: string }) => {
      const query = pageParam
        ? `${path.includes('?') ? '&' : '?'}before=${pageParam}`
        : '';
      return get<QuipPage>(`${path}${query}`);
    },
    initialPageParam: '',
    getNextPageParam: (page: QuipPage) => page.nextCursor ?? undefined,
    refetchInterval: REFRESH_MS,
  };
}

const feedOptions = (tab: FeedTab) => ({
  ...pagedOptions(quipsKeys.feed(tab).queryKey, `?tab=${tab}`),
  placeholderData: keepPreviousData,
});

/** The account to message, asked for only when someone presses Message. */
export const fetchQuipsContact = (handle: string) =>
  get<{ userId: string }>(`/profiles/${who(handle)}/contact`);

const profileQuipsOptions = (ref: string) =>
  pagedOptions(
    quipsKeys.profileQuips(ref).queryKey,
    `/profiles/${who(ref)}/quips`
  );

const profileOptions = (ref: string) => ({
  queryKey: quipsKeys.profile(ref).queryKey,
  queryFn: () => get<QuipsProfile>(`/profiles/${who(ref)}`),
  retry: 1,
});

const threadOptions = (id: string) => ({
  queryKey: quipsKeys.thread(id).queryKey,
  queryFn: () => get<QuipThread>(`/${id}`),
  retry: 1,
  refetchInterval: REFRESH_MS,
});

export const useQuipsFeedQuery = (tab: Accessor<FeedTab>) =>
  useInfiniteQuery(() => feedOptions(tab()));

export const useProfileQuipsQuery = (ref: Accessor<string>) =>
  useInfiniteQuery(() => profileQuipsOptions(ref()));

export const useQuipsProfileQuery = (ref: Accessor<string>) =>
  useQuery(() => profileOptions(ref()));

export const useQuipThreadQuery = (id: Accessor<string>) =>
  useQuery(() => threadOptions(id()));

/** Every change can show in several lists, so all quips reads run again. */
function useQuipsMutation<V, T>(run: (value: V) => Promise<T>) {
  const client = useQueryClient();
  return useMutation(() => ({
    mutationFn: run,
    // Not returned: a caller's own `onSuccess` runs before the refetch can
    // take its component away (a renamed handle, a deleted quip).
    onSettled: () => {
      void client.invalidateQueries({ queryKey: quipsKeys._def });
    },
  }));
}

export const usePostQuipMutation = () =>
  useQuipsMutation((quip: { body: string; parentId?: string }) =>
    send<Quip>('POST', '', quip)
  );

export const useDeleteQuipMutation = () =>
  useQuipsMutation((id: string) =>
    send<Record<string, never>>('DELETE', `/${id}`)
  );

export const useLikeQuipMutation = () =>
  useQuipsMutation((like: { id: string; liked: boolean }) =>
    send<Quip>(like.liked ? 'PUT' : 'DELETE', `/${like.id}/like`)
  );

export const useFollowMutation = () =>
  useQuipsMutation((follow: { handle: string; following: boolean }) =>
    send<QuipsProfile>(
      follow.following ? 'PUT' : 'DELETE',
      `/profiles/${who(follow.handle)}/follow`
    )
  );

export const useUpdateProfileMutation = () =>
  useQuipsMutation((update: { handle: string; bio: string }) =>
    send<QuipsProfile>('PATCH', '/profiles/me', update)
  );
