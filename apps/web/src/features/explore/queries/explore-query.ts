import {
  loadPublicCatalog,
  loadPublicPortfolio,
} from '@app/features/public-site/data/public-data';
import { throwOnErr } from '@core/util/result';
import { queryOptions } from '@tanstack/solid-query';
import { err, ok, type Result } from 'neverthrow';
import { type ExploreContent, exploreContent } from '../core/explore-model';
import { exploreKeys } from './keys';

type ReadResult<T> = Result<T, { code: string; message: string }[]>;

/**
 * Explore's content, from V2's own copy of the public catalog and portfolio
 * (features/public-site/data). No server is asked; the files load as one
 * chunk the first time Explore opens.
 */
export async function readExplore(): Promise<ReadResult<ExploreContent>> {
  try {
    const [portfolio, catalog] = await Promise.all([
      loadPublicPortfolio(),
      loadPublicCatalog(),
    ]);
    return ok(exploreContent(portfolio, catalog));
  } catch (error) {
    return err([
      {
        code: 'LOAD_ERROR',
        message:
          error instanceof Error ? error.message : 'Explore could not load',
      },
    ]);
  }
}

export function exploreQueryOptions() {
  return queryOptions({
    queryKey: exploreKeys.home.queryKey,
    queryFn: () => throwOnErr(() => readExplore()),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
}
