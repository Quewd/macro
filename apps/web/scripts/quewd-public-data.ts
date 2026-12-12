/**
 * Keeps V2's copy of quewd.com's public catalog, portfolio and listings
 * (src/features/public-site/data/*.json). Explore, /portfolio, /p/<handle>
 * and /services read only these files; nothing asks the old app at runtime.
 *
 * The files hold media addresses WITHOUT signatures (`{{t}}` where the token
 * goes) and only the fields the pages show. V2's image proxy service signs
 * them on request (`GET /public-media/explore`), for exactly the subjects
 * this script lists in services/image_proxy_service/data/explore-media-subjects.json.
 *
 *   bun scripts/quewd-public-data.ts pull   copy everything from the old app
 *     again (legacy.quewd.com), while it still answers, then `trim`.
 *   bun scripts/quewd-public-data.ts trim   re-trim the files in place and
 *     rewrite the subjects list (no network).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(HERE, '../src/features/public-site/data');
const SUBJECTS_FILE = join(
  HERE,
  '../../../services/image_proxy_service/data/explore-media-subjects.json'
);
const LEGACY = 'https://legacy.quewd.com';
/** The marketplace store every public listing lives in. */
const STORE = 'reelroom';
const FILES = {
  portfolio: { path: '/api/commerce/portfolio?scope=all', key: 'items' },
  catalog: { path: '/api/commerce/catalog', key: 'products' },
} as const;

/** Where a media address's token goes, in the bundled files. */
export const TOKEN_SLOT = '{{t}}';

const TOKEN = /^(\d+)\.(guest)\.([A-Za-z0-9_-]+)$/;
const SCOPED = /^\/_t\/[^/]+\/(cms\/m4k-v\d+\/[^/]+\/)(.*)$/;

/** The token in a media address (`?t=` or `/_t/`), or null. */
export function mediaToken(url: string): { exp: number; uid: string } | null {
  const parsed = new URL(url);
  const raw =
    parsed.searchParams.get('t') ??
    (parsed.pathname.match(/^\/_t\/([^/]+)\//)?.[1] || null);
  const match = raw?.match(TOKEN);
  return match ? { exp: Number(match[1]), uid: match[2] } : null;
}

/**
 * A signed media address without its signature, and the subject the signer
 * signs for it: the file key for `?t=`, the folder scope for `/_t/` (HLS).
 */
export function unsignMediaUrl(
  url: string
): { url: string; subject: string } | null {
  if (!mediaToken(url)) return null;
  const parsed = new URL(url);
  const scoped = parsed.pathname.match(SCOPED);
  if (scoped) {
    return {
      url: `${parsed.origin}/_t/${TOKEN_SLOT}/${scoped[1]}${scoped[2]}`,
      subject: decodeURIComponent(scoped[1]),
    };
  }
  const key = parsed.pathname
    .slice(1)
    .split('/')
    .map(decodeURIComponent)
    .join('/');
  parsed.searchParams.delete('t');
  const rest = parsed.searchParams.toString();
  return {
    url: `${parsed.origin}${parsed.pathname}?${rest ? `${rest}&` : ''}t=${TOKEN_SLOT}`,
    subject: key,
  };
}

/** Every signed address in a string (a `srcset` holds several) unsigned. */
export function unsignText(text: string, subjects: Set<string>): string {
  return text.replace(/https:\/\/[^\s,]+/g, (url) => {
    const unsigned = unsignMediaUrl(url);
    if (!unsigned) return url;
    subjects.add(unsigned.subject);
    return unsigned.url;
  });
}

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((entry) => mapStrings(entry, fn));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, mapStrings(entry, fn)])
    );
  return value;
}

function pick(value: unknown, keys: readonly string[]) {
  const record = (value ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    keys.filter((key) => record[key] != null).map((key) => [key, record[key]])
  );
}

// Only what Explore, /portfolio, /p/<handle> and /services show.
const PORTFOLIO_FIELDS = [
  'id',
  'slug',
  'title',
  'client',
  'videoType',
  'format',
  'description',
  'width',
  'height',
  'videoUrl',
  'tileUrl',
  'loopUrl',
  'loopSdUrl',
  'loopFhdUrl',
  'posterUrl',
  'posterHdUrl',
] as const;
const MEDIA4K_FIELDS = [
  'loopH264Url',
  'loopHdUrl',
  'loopSdUrl',
  'posterSmallUrl',
  'posterLargeUrl',
  'posterWebpUrl',
] as const;
const CATALOG_FIELDS = [
  'id',
  'slug',
  'title',
  'kind',
  'startingPriceCents',
  'startingIncludedWords',
] as const;
const LISTING_FIELDS = [
  'organizationName',
  'organizationSlug',
  'listingId',
  'listingSlug',
  'kind',
  'title',
  'description',
  'amountCents',
  'currency',
  'packages',
  'featured',
] as const;
const PACKAGE_FIELDS = [
  'key',
  'title',
  'description',
  'priceCents',
  'deliverables',
  'deliveryDays',
  'revisionCount',
  'usageRights',
  'wordPricing',
] as const;

/**
 * The whole video as one file. An HLS playlist cannot be signed as one
 * address, so its 1080p mp4 (same length, with sound) stands in for it.
 */
function fullVideo(item: Record<string, unknown>) {
  const { scrubUrl } = (item.media4k ?? {}) as { scrubUrl?: string | null };
  return scrubUrl && String(item.videoUrl ?? '').includes('.m3u8')
    ? { videoUrl: scrubUrl }
    : {};
}

export function trimPortfolioItem(item: unknown) {
  const record = item as Record<string, unknown>;
  const creator = record.creator as Record<string, unknown> | null | undefined;
  return {
    ...(pick(item, PORTFOLIO_FIELDS) as { videoUrl?: unknown }),
    ...fullVideo(record),
    ...(record.media4k ? { media4k: pick(record.media4k, MEDIA4K_FIELDS) } : {}),
    ...(creator ? { creator: pick(creator, ['name', 'href']) } : {}),
  };
}

export function trimListing(listing: unknown) {
  const record = listing as Record<string, unknown>;
  return {
    ...pick(listing, LISTING_FIELDS),
    packages: ((record.packages as unknown[]) ?? []).map((pack) =>
      pick(pack, PACKAGE_FIELDS)
    ),
  };
}

function read(name: string) {
  return JSON.parse(readFileSync(join(DATA_DIR, `${name}.json`), 'utf8'));
}

function write(name: string, body: unknown) {
  writeFileSync(
    join(DATA_DIR, `${name}.json`),
    `${JSON.stringify(body, null, 1)}\n`
  );
}

/** Trim the data files to what the pages show, unsigned, and list the subjects. */
function trim() {
  const subjects = new Set<string>();
  const unsign = (body: unknown) =>
    mapStrings(body, (text) => unsignText(text, subjects));
  write('portfolio', {
    items: unsign(read('portfolio').items.map(trimPortfolioItem)),
  });
  write('catalog', {
    products: read('catalog').products.map((product: unknown) =>
      pick(product, CATALOG_FIELDS)
    ),
  });
  write('listings', { listings: unsign(read('listings').listings.map(trimListing)) });
  writeFileSync(
    SUBJECTS_FILE,
    `${JSON.stringify([...subjects].sort(), null, 1)}\n`
  );
  console.log(`subjects: ${subjects.size}`);
}

async function fetchJson(path: string) {
  const response = await fetch(`${LEGACY}${path}`, {
    headers: { accept: 'application/json' },
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

async function pull() {
  for (const [name, file] of Object.entries(FILES)) {
    const body = (await fetchJson(file.path)) as Record<string, unknown[]>;
    if (!Array.isArray(body[file.key]) || body[file.key].length === 0)
      throw new Error(`${file.path}: no ${file.key}`);
    write(name, { [file.key]: body[file.key] });
    console.log(`${name}: ${body[file.key].length} ${file.key}`);
  }
  await pullListings();
  trim();
}

/**
 * Every catalog listing's public page data (/services/<store>/<slug>): the
 * product with its packages, and the portfolio videos it features.
 */
async function pullListings() {
  const catalog = read('catalog') as { products: { slug: string }[] };
  const portfolio = read('portfolio') as { items: { slug: string }[] };
  const known = new Set(portfolio.items.map((item) => item.slug));
  const listings = [];
  for (const { slug } of catalog.products) {
    const { product } = (await fetchJson(
      `/api/commerce/store/${STORE}/${encodeURIComponent(slug)}`
    )) as { product: Record<string, unknown> };
    const featured = (await fetchJson(
      `/api/commerce/portfolio?scope=featured&listing=${encodeURIComponent(slug)}`
    )) as { items: { slug: string }[] };
    listings.push({
      ...product,
      featured: [...new Set(featured.items.map((item) => item.slug))].filter(
        (item) => known.has(item)
      ),
    });
  }
  write('listings', { listings });
  console.log(`listings: ${listings.length}`);
}

if (import.meta.main) {
  const command = process.argv[2];
  if (command === 'pull') await pull();
  else if (command === 'trim') trim();
  else {
    console.error('usage: bun scripts/quewd-public-data.ts pull|trim');
    process.exit(2);
  }
}
