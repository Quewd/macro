import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';
import { throwOnErr } from '@core/util/result';
import { createQueryKeys } from '@lukemorales/query-key-factory';
import { queryOptions } from '@tanstack/solid-query';
import { imageMakersAvailable } from '../core/tools';

/** `GET /images/makers`: the image makers, plus the person's image apps. */
type ImageMakersResponse = { available?: boolean }[] | { makers?: unknown };

export const imageMakerKeys = createQueryKeys('image-makers', {
  /** The image makers this person can use. */
  list: null,
});

/**
 * Whether Create image can run for this person: at least one maker from the
 * cognition API's `GET /images/makers` is available. Any failure (including a
 * server without the endpoint yet) reads as not available, so the entry is
 * never shown dead.
 */
export const imageAvailableQueryOptions = () =>
  queryOptions({
    queryKey: imageMakerKeys.list.queryKey,
    queryFn: async () => {
      const makers = await throwOnErr(() =>
        fetchWithToken<ImageMakersResponse>(
          `${SERVER_HOSTS['cognition-service']}/images/makers`,
          { method: 'GET' }
        )
      );
      return imageMakersAvailable(
        Array.isArray(makers) ? makers : makers.makers
      );
    },
    retry: false,
    staleTime: 5 * 60_000,
  });
