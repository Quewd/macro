import { SERVER_HOSTS } from '@core/constant/servers';
import { useUserId } from '@core/context/user';
import { thrownResultErrorHasCode, throwOnErr } from '@core/util/result';
import { fetchWithAuth } from '@service-auth/fetch';
import { useQuery } from '@tanstack/solid-query';
import { type OrderScripts, ownerAnswer } from '../core/script-list';
import { teleprompterKeys } from './keys';

const readScripts = () =>
  fetchWithAuth<OrderScripts>(
    `${SERVER_HOSTS['auth-service']}/user/teleprompter/scripts`
  );

const isRefused = (error: unknown) =>
  thrownResultErrorHasCode(error, 'NOT_FOUND');

const scriptsQueryOptions = (userId: string | undefined) => ({
  queryKey: teleprompterKeys.scripts(userId ?? '').queryKey,
  queryFn: () => throwOnErr(readScripts),
  enabled: userId !== undefined,
  throwOnError: false,
  retry: (failures: number, error: unknown) =>
    failures < 2 && !isRefused(error),
});

const MINUTE = 60_000;

/** An open teleprompter looks for new orders. */
const LIVE = {
  refetchOnMount: 'always',
  refetchOnWindowFocus: 'always',
  refetchInterval: MINUTE,
} as const;

/** A way in asks once, and again only while the server can't answer. */
const ENTRY = {
  staleTime: Number.POSITIVE_INFINITY,
  refetchOnWindowFocus: false,
  refetchInterval: (query: { state: { error: unknown } }) =>
    query.state.error && !isRefused(query.state.error) ? MINUTE : false,
} as const;

/**
 * The scripts of the orders to film. The server answers only the
 * teleprompter's owner; everyone else gets `owner: false` (older servers: a
 * 404), so its answer is also what shows or hides the teleprompter. `live` keeps the list up to date.
 */
export function useOrderScripts(options: { live?: boolean } = {}) {
  const userId = useUserId();
  const query = useQuery(() => ({
    ...scriptsQueryOptions(userId()),
    ...(options.live ? LIVE : ENTRY),
  }));
  const answer = () => (query.isPending ? undefined : ownerAnswer(query.data));
  return {
    scripts: () => answer()?.scripts,
    /** Only from an answer to this page: an old one can't tell what ended. */
    delivered: () =>
      query.isSuccess && query.isFetchedAfterMount
        ? answer()?.delivered
        : undefined,
    loading: () => query.isPending,
    refused: () =>
      isRefused(query.error) || query.data?.owner === false,
    retry: () => query.refetch(),
  };
}
