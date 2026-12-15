import { SERVER_HOSTS } from '@core/constant/servers';
import { useUserId } from '@core/context/user';
import { thrownResultErrorHasCode, throwOnErr } from '@core/util/result';
import { fetchWithAuth } from '@service-auth/fetch';
import { useQuery } from '@tanstack/solid-query';
import type { OrderScript } from '../core/script-list';
import { teleprompterKeys } from './keys';

const readScripts = () =>
  fetchWithAuth<{ scripts: OrderScript[] }>(
    `${SERVER_HOSTS['auth-service']}/user/teleprompter/scripts`
  );

const isRefused = (error: unknown) =>
  thrownResultErrorHasCode(error, 'NOT_FOUND');

const scriptsQueryOptions = (userId: string | undefined) => ({
  queryKey: teleprompterKeys.scripts(userId ?? '').queryKey,
  queryFn: async () => (await throwOnErr(readScripts)).scripts,
  enabled: userId !== undefined,
  throwOnError: false,
  retry: (failures: number, error: unknown) =>
    failures < 2 && !isRefused(error),
});

/** How often an open teleprompter looks for new orders. */
const LIVE = { refetchOnMount: 'always', refetchInterval: 60_000 } as const;

/**
 * The scripts of the orders to film. The server answers only the
 * teleprompter's owner and refuses everyone else, so its answer is also what
 * shows or hides the teleprompter. `live` keeps the list up to date.
 */
export function useOrderScripts(options: { live?: boolean } = {}) {
  const userId = useUserId();
  const query = useQuery(() => ({
    ...scriptsQueryOptions(userId()),
    ...(options.live ? LIVE : {}),
  }));
  return {
    scripts: () => (query.isPending ? undefined : query.data),
    loading: () => query.isPending,
    refused: () => isRefused(query.error),
    retry: () => query.refetch(),
  };
}
