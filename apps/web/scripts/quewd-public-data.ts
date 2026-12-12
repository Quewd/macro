/**
 * Keeps V2's copy of quewd.com's public catalog and portfolio
 * (src/features/public-site/data/*.json) fresh. Explore, /portfolio, /p/<handle>
 * and /services read only these files; nothing asks the old app at runtime.
 *
 *   bun scripts/quewd-public-data.ts resign   re-sign every media address
 *     (needs EXPLORE_MEDIA_CDN_SIGNING_KEY, the quewd-media-cdn worker's key).
 *     Run before the earliest address expires; public-data.test.ts fails 14
 *     days ahead. No old app involved.
 *   bun scripts/quewd-public-data.ts pull     copy the catalog and portfolio
 *     from the old app again (legacy.quewd.com), while it still answers.
 */
import { createHmac } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../src/features/public-site/data'
);
const LEGACY = 'https://legacy.quewd.com';
/** The marketplace store every public listing lives in. */
const STORE = 'reelroom';
const FILES = {
  portfolio: { path: '/api/commerce/portfolio?scope=all', key: 'items' },
  catalog: { path: '/api/commerce/catalog', key: 'products' },
} as const;

/** The 30-day bucket quewd.com's signer uses for public immutable media. */
export const PUBLIC_BUCKET_SECONDS = 30 * 24 * 3600;
const DAY_SECONDS = 24 * 3600;

const TOKEN = /^(\d+)\.(guest)\.([A-Za-z0-9_-]+)$/;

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
 * The same address with a fresh signature (packages/storage/cdn.ts on
 * quewd.com: HMAC-SHA256 over `v1\n<key or folder>\n<uid>\n<exp>`). A
 * public-bucket address keeps the 30-to-60-day window; any other keeps 24 h.
 */
export function resignMediaUrl(
  url: string,
  signingKey: string,
  nowSec: number
): string {
  const token = mediaToken(url);
  if (!token) return url;
  const parsed = new URL(url);
  const longLived = token.exp % PUBLIC_BUCKET_SECONDS === 0;
  const exp = longLived
    ? Math.ceil((nowSec + PUBLIC_BUCKET_SECONDS) / PUBLIC_BUCKET_SECONDS) *
      PUBLIC_BUCKET_SECONDS
    : nowSec + DAY_SECONDS;
  const sign = (subject: string) =>
    createHmac('sha256', signingKey)
      .update(`v1\n${subject}\n${token.uid}\n${exp}`)
      .digest('base64url');
  const scoped = parsed.pathname.match(/^\/_t\/[^/]+\/(cms\/m4k-v\d+\/[^/]+\/)(.*)$/);
  if (scoped) {
    const scope = decodeURIComponent(scoped[1]);
    return `${parsed.origin}/_t/${exp}.${token.uid}.${sign(scope)}/${scoped[1]}${scoped[2]}`;
  }
  const key = parsed.pathname.slice(1).split('/').map(decodeURIComponent).join('/');
  parsed.searchParams.set('t', `${exp}.${token.uid}.${sign(key)}`);
  return parsed.toString();
}

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapStrings(item, fn)])
    );
  return value;
}

type DataFile = keyof typeof FILES | 'listings';
const DATA_FILES: DataFile[] = ['portfolio', 'catalog', 'listings'];

function write(name: DataFile, body: unknown) {
  writeFileSync(join(DATA_DIR, `${name}.json`), `${JSON.stringify(body, null, 1)}\n`);
}

async function pull() {
  for (const [name, file] of Object.entries(FILES) as [keyof typeof FILES, (typeof FILES)[keyof typeof FILES]][]) {
    const response = await fetch(`${LEGACY}${file.path}`, {
      headers: { accept: 'application/json' },
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`${file.path}: ${response.status}`);
    const body = (await response.json()) as Record<string, unknown[]>;
    if (!Array.isArray(body[file.key]) || body[file.key].length === 0)
      throw new Error(`${file.path}: no ${file.key}`);
    write(name, { [file.key]: body[file.key] });
    console.log(`${name}: ${body[file.key].length} ${file.key}`);
  }
  await pullListings();
}

/**
 * Every catalog listing's public page data (/services/<store>/<slug>): the
 * product with its packages, and the portfolio videos it features. The
 * listing's own gallery is left out: its addresses are 24-hour ones.
 */
async function pullListings() {
  const read = async (path: string) => {
    const response = await fetch(`${LEGACY}${path}`, {
      headers: { accept: 'application/json' },
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  };
  const catalog = JSON.parse(
    readFileSync(join(DATA_DIR, 'catalog.json'), 'utf8')
  ) as { products: { slug: string }[] };
  const portfolio = JSON.parse(
    readFileSync(join(DATA_DIR, 'portfolio.json'), 'utf8')
  ) as { items: { slug: string }[] };
  const known = new Set(portfolio.items.map((item) => item.slug));
  const listings = [];
  for (const { slug } of catalog.products) {
    const { product } = (await read(
      `/api/commerce/store/${STORE}/${encodeURIComponent(slug)}`
    )) as { product: Record<string, unknown> };
    const featured = (await read(
      `/api/commerce/portfolio?scope=featured&listing=${encodeURIComponent(slug)}`
    )) as { items: { slug: string }[] };
    const { authoredVideoGallery: _gallery, thumbnailUrl: _thumb, ...rest } =
      product;
    listings.push({
      ...rest,
      featured: [...new Set(featured.items.map((item) => item.slug))].filter(
        (item) => known.has(item)
      ),
    });
  }
  write('listings', { listings });
  console.log(`listings: ${listings.length}`);
}

function resign() {
  const signingKey = process.env.EXPLORE_MEDIA_CDN_SIGNING_KEY;
  if (!signingKey) throw new Error('EXPLORE_MEDIA_CDN_SIGNING_KEY is not set');
  const now = Math.floor(Date.now() / 1000);
  for (const name of DATA_FILES) {
    const path = join(DATA_DIR, `${name}.json`);
    const body = JSON.parse(readFileSync(path, 'utf8'));
    write(
      name,
      mapStrings(body, (text) =>
        text.startsWith('https://') && mediaToken(text)
          ? resignMediaUrl(text, signingKey, now)
          : text
      )
    );
    console.log(`${name}: re-signed`);
  }
}

if (import.meta.main) {
  const command = process.argv[2];
  if (command === 'pull') await pull();
  else if (command === 'resign') resign();
  else {
    console.error('usage: bun scripts/quewd-public-data.ts pull|resign');
    process.exit(2);
  }
}
