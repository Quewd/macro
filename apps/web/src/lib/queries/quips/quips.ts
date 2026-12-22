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
  Discover,
  FeedTab,
  FeedTopicState,
  NewQuip,
  NotificationPage,
  ProfileTab,
  ProfileUpdate,
  Quip,
  QuipPage,
  QuipsProfile,
  QuipThread,
  ReportEntry,
  SearchResults,
  SourceTopic,
} from './types';

/** Only the bell polls: it is one small request. Lists refresh on focus and after your own actions. */
const REFRESH_MS = 60_000;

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
  };
}

/**
 * The home feed pages people's quips and, after them, a capped share of
 * source feeds; each has its own cursor, carried together as a query string.
 */
const feedNext = (page: QuipPage): string | undefined => {
  if (!page.nextCursor && !page.nextSourceCursor) return undefined;
  const next = new URLSearchParams();
  if (page.nextCursor) next.set('before', page.nextCursor);
  else next.set('peopleDone', 'true');
  if (page.nextSourceCursor) next.set('sourceBefore', page.nextSourceCursor);
  return next.toString();
};

const feedOptions = (tab: FeedTab) => ({
  queryKey: quipsKeys.feed(tab).queryKey,
  queryFn: ({ pageParam }: { pageParam: string }) =>
    get<QuipPage>(`?tab=${tab}${pageParam ? `&${pageParam}` : ''}`),
  initialPageParam: '',
  getNextPageParam: feedNext,
  placeholderData: keepPreviousData,
});

/**
 * The profile of an account from a team or conversation of yours. The id holds
 * an email address, so it travels in the body, never in an address.
 */
export const lookupQuipsProfile = (userId: string) =>
  send<QuipsProfile>('POST', '/lookup', { userId });

/** The direct message with a profile's owner, made when there is none. */
export const openQuipsConversation = (handle: string) =>
  send<{ channelId: string }>('POST', `/profiles/${who(handle)}/message`);

const profileQuipsOptions = (ref: string, tab: ProfileTab) =>
  pagedOptions(
    quipsKeys.profileQuips(ref, tab).queryKey,
    `/profiles/${who(ref)}/quips?tab=${tab}`
  );

const profileOptions = (ref: string) => ({
  queryKey: quipsKeys.profile(ref).queryKey,
  queryFn: () => get<QuipsProfile>(`/profiles/${who(ref)}`),
  retry: 1,
});

const threadOptions = (id: string) => ({
  queryKey: quipsKeys.thread(id).queryKey,
  queryFn: ({ pageParam }: { pageParam: string }) =>
    get<QuipThread>(`/${id}${pageParam ? `?after=${pageParam}` : ''}`),
  initialPageParam: '',
  getNextPageParam: (page: QuipThread) => page.nextCursor ?? undefined,
  retry: 1,
});

export const useQuipsFeedQuery = (tab: Accessor<FeedTab>) =>
  useInfiniteQuery(() => feedOptions(tab()));

export const useProfileQuipsQuery = (
  ref: Accessor<string>,
  tab: Accessor<ProfileTab>
) => useInfiniteQuery(() => profileQuipsOptions(ref(), tab()));

export const useTagQuipsQuery = (tag: Accessor<string>) =>
  useInfiniteQuery(() =>
    pagedOptions(
      quipsKeys.tag(tag()).queryKey,
      `/tags/${encodeURIComponent(tag())}`
    )
  );

const quipsSearchOptions = (query: string) => ({
  queryKey: quipsKeys.search(query).queryKey,
  queryFn: ({ pageParam }: { pageParam: string }) =>
    get<SearchResults>(
      `/search?q=${encodeURIComponent(query)}${pageParam ? `&before=${pageParam}` : ''}`
    ),
  initialPageParam: '',
  getNextPageParam: (page: SearchResults) => page.quips.nextCursor ?? undefined,
  enabled: query.trim().length >= 2,
});

const DISCOVER_OPTIONS = {
  queryKey: quipsKeys.discover.queryKey,
  queryFn: () => get<Discover>('/discover'),
  staleTime: 60_000,
  refetchInterval: 120_000,
};

const NOTIFICATIONS_OPTIONS = {
  queryKey: quipsKeys.notifications.queryKey,
  queryFn: ({ pageParam }: { pageParam: string }) =>
    get<NotificationPage>(
      `/notifications${pageParam ? `?before=${pageParam}` : ''}`
    ),
  initialPageParam: '',
  getNextPageParam: (page: NotificationPage) => page.nextCursor ?? undefined,
};

const UNREAD_OPTIONS = {
  queryKey: quipsKeys.unread.queryKey,
  queryFn: () => get<{ unread: number }>('/notifications/unread'),
  refetchInterval: REFRESH_MS,
};

const reportsOptions = (enabled: boolean) => ({
  queryKey: quipsKeys.reports.queryKey,
  queryFn: () =>
    throwOnErr(() =>
      dssFetch<ReportEntry[]>('/quips/reports', { method: 'GET' })
    ),
  enabled,
  retry: false,
});

/** People and quips matching some words; people come with the first page. */
export const useQuipsSearchQuery = (query: Accessor<string>) =>
  useInfiniteQuery(() => quipsSearchOptions(query()));

/** Trending tags and people to follow. */
export const useDiscoverQuery = () => useQuery(() => DISCOVER_OPTIONS);

export const useQuipsNotificationsQuery = () =>
  useInfiniteQuery(() => NOTIFICATIONS_OPTIONS);

/** How many notifications are waiting, for the bell. */
export const useQuipsUnreadQuery = () => useQuery(() => UNREAD_OPTIONS);

/** Reports on quips: only the official account may ask (anyone else gets "not found"). */
export const useQuipsReportsQuery = (enabled: Accessor<boolean>) =>
  useQuery(() => reportsOptions(enabled()));

export const useQuipsProfileQuery = (ref: Accessor<string>) =>
  useQuery(() => profileOptions(ref()));

export const useQuipThreadQuery = (id: Accessor<string>) =>
  useInfiniteQuery(() => threadOptions(id()));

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
  useQuipsMutation((quip: NewQuip) => send<Quip>('POST', '', quip));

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
  useQuipsMutation((update: ProfileUpdate) =>
    send<QuipsProfile>('PATCH', '/profiles/me', update)
  );

export const useRepostMutation = () =>
  useQuipsMutation((repost: { id: string; reposted: boolean }) =>
    send<Quip>(repost.reposted ? 'PUT' : 'DELETE', `/${repost.id}/repost`)
  );

export const useReportMutation = () =>
  useQuipsMutation((report: { id: string; reason: string }) =>
    send<Record<string, never>>('POST', `/${report.id}/report`, {
      reason: report.reason,
    })
  );

export const useMuteMutation = () =>
  useQuipsMutation((mute: { handle: string; muted: boolean }) =>
    send<QuipsProfile>(
      mute.muted ? 'PUT' : 'DELETE',
      `/profiles/${who(mute.handle)}/mute`
    )
  );

export const useBlockMutation = () =>
  useQuipsMutation((block: { handle: string; blocked: boolean }) =>
    send<QuipsProfile>(
      block.blocked ? 'PUT' : 'DELETE',
      `/profiles/${who(block.handle)}/block`
    )
  );

const FEEDS_OPTIONS = {
  queryKey: quipsKeys.feeds.queryKey,
  queryFn: () =>
    throwOnErr(() =>
      dssFetch<FeedTopicState[]>('/quips/feeds', { method: 'GET' })
    ),
};

/** The Feeds list: each topic of source feeds, on or off. */
export const useQuipsFeedsQuery = () => useQuery(() => FEEDS_OPTIONS);

export const useSetFeedTopicMutation = () =>
  useQuipsMutation((topic: { topic: SourceTopic; enabled: boolean }) =>
    throwOnErr(() =>
      dssFetch<FeedTopicState[]>(`/quips/feeds/${topic.topic}`, {
        method: topic.enabled ? 'PUT' : 'DELETE',
      })
    )
  );

/** Asks to claim or remove a source feed; the team reads it. */
export const useSourceRequestMutation = () =>
  useQuipsMutation(
    (request: {
      handle: string;
      kind: 'claim' | 'remove';
      contact: string;
      note: string;
    }) =>
      send<Record<string, never>>(
        'POST',
        `/profiles/${who(request.handle)}/source-request`,
        { kind: request.kind, contact: request.contact, note: request.note }
      )
  );

/** Marks every notification as seen. */
export const useMarkNotificationsReadMutation = () =>
  useQuipsMutation(() =>
    send<Record<string, never>>('DELETE', '/notifications')
  );
