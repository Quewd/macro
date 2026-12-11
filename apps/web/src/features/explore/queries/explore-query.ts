import { throwOnErr } from '@core/util/result';
import { safeFetch } from '@core/util/safeFetch';
import { queryOptions } from '@tanstack/solid-query';
import { err, ok, type Result } from 'neverthrow';
import { z } from 'zod';
import {
  type CatalogProduct,
  type ExploreContent,
  exploreContent,
  type PortfolioItem,
  QUEWD_ORIGIN,
} from '../core/explore-model';
import { QUEWD_PUBLIC_PROXY_PREFIX } from '../core/public-proxy';
import { exploreKeys } from './keys';

/**
 * Explore reads quewd.com's two public, read-only endpoints. quewd.com sends
 * no CORS headers, so the page asks its own origin first (the V2 web server
 * forwards exactly these two GETs, scripts/quewd-public-proxy.ts) and quewd.com
 * itself only when no proxy answers (a runtime that allows the direct read).
 */
const CATALOG_PATH = '/api/commerce/catalog';
/** `scope=all`: the whole public portfolio, as quewd.com's Explore reads it. */
const PORTFOLIO_PATH = '/api/commerce/portfolio?scope=all';

const nullableString = z.string().nullish();

const PORTFOLIO_ITEM = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  client: nullableString,
  width: z.number(),
  height: z.number(),
  videoUrl: nullableString,
  tileUrl: nullableString,
  loopUrl: nullableString,
  loopSdUrl: nullableString,
  loopFhdUrl: nullableString,
  posterUrl: nullableString,
  posterHdUrl: nullableString,
  media4k: z
    .object({
      loopH264Url: nullableString,
      loopHevcUrl: nullableString,
      loopHevcType: nullableString,
      loopHdUrl: nullableString,
      loopSdUrl: nullableString,
      loopIs4k: z.boolean().nullish(),
      posterSmallUrl: nullableString,
      posterWebpUrl: nullableString,
    })
    .nullish(),
});

const PORTFOLIO_RESPONSE = z.object({ items: z.array(PORTFOLIO_ITEM) });

const CATALOG_PRODUCT = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  kind: z.string(),
  startingPriceCents: z.number().nullish(),
  startingIncludedWords: z.number().nullish(),
});

const CATALOG_RESPONSE = z.object({ products: z.array(CATALOG_PRODUCT) });

export type ExploreReadError = { kind: 'unreachable' } | { kind: 'invalid' };

type ReadResult<T> = Result<T, { code: string; message: string }[]>;

/** The two addresses a public path is read from, the page's own origin first. */
export function publicReadUrls(
  path: string,
  pageOrigin: string | undefined
): string[] {
  const direct = `${QUEWD_ORIGIN}${path}`;
  if (!pageOrigin || !/^https?:/.test(pageOrigin)) return [direct];
  return [`${pageOrigin}${QUEWD_PUBLIC_PROXY_PREFIX}${path}`, direct];
}

async function readPublic<T>(
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal
): Promise<ReadResult<T>> {
  let failure: ReadResult<T> = err([
    { code: 'NETWORK_ERROR', message: 'quewd.com could not be reached' },
  ]);
  for (const url of publicReadUrls(path, globalThis.location?.origin)) {
    const response = await safeFetch<Record<string, unknown>>(url, {
      method: 'GET',
      credentials: 'omit',
      signal,
    });
    if (response.isErr()) {
      failure = err(response.error);
      continue;
    }
    const parsed = schema.safeParse(response.value);
    if (parsed.success) return ok(parsed.data);
    failure = err([
      { code: 'INVALID_JSON', message: 'quewd.com answered an unknown shape' },
    ]);
  }
  return failure;
}

/** Both reads at once; the page needs both. */
export async function readExplore(
  signal?: AbortSignal
): Promise<ReadResult<ExploreContent>> {
  const [portfolio, catalog] = await Promise.all([
    readPublic(PORTFOLIO_PATH, PORTFOLIO_RESPONSE, signal),
    readPublic(CATALOG_PATH, CATALOG_RESPONSE, signal),
  ]);
  if (portfolio.isErr()) return err(portfolio.error);
  if (catalog.isErr()) return err(catalog.error);
  return ok(
    exploreContent(
      portfolio.value.items as PortfolioItem[],
      catalog.value.products as CatalogProduct[]
    )
  );
}

/** The signed media addresses last weeks, so a few minutes of cache is safe. */
export function exploreQueryOptions() {
  return queryOptions({
    queryKey: exploreKeys.home.queryKey,
    queryFn: ({ signal }) => throwOnErr(() => readExplore(signal)),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
