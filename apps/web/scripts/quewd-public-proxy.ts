import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import {
  QUEWD_PUBLIC_PROXY_PREFIX,
  QUEWD_PUBLIC_READS,
} from '../src/features/explore/core/public-proxy';

// The old app keeps answering on legacy.quewd.com; quewd.com itself moves to V2 at cutover.
const UPSTREAM = 'https://legacy.quewd.com';

export type PublicProxyDecision =
  | { kind: 'pass' }
  | { kind: 'refuse'; status: 404 | 405 }
  | { kind: 'forward'; upstream: string };

/**
 * What the proxy does with a request: requests outside its prefix pass on;
 * inside it only a GET (or HEAD) of an allow-listed read (exact path and
 * query) is forwarded; everything else is refused.
 */
export function decidePublicProxy(
  url: string | undefined,
  method: string | undefined
): PublicProxyDecision {
  if (!url?.startsWith(`${QUEWD_PUBLIC_PROXY_PREFIX}/`)) return { kind: 'pass' };
  const rest = url.slice(QUEWD_PUBLIC_PROXY_PREFIX.length);
  const parsed = new URL(rest, UPSTREAM);
  if (
    parsed.origin !== UPSTREAM ||
    !QUEWD_PUBLIC_READS.includes(`${parsed.pathname}${parsed.search}`)
  )
    return { kind: 'refuse', status: 404 };
  if (method !== 'GET' && method !== 'HEAD')
    return { kind: 'refuse', status: 405 };
  return { kind: 'forward', upstream: `${UPSTREAM}${parsed.pathname}${parsed.search}` };
}

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; body: Buffer }>();

type Upstream = { status: number; body: Buffer } | { status: 502 };

/**
 * One upstream read: no cookies or auth cross (the public endpoints answer
 * every viewer alike), redirects are refused so the read never leaves
 * quewd.com, and only JSON is passed on. Good answers are kept a minute.
 */
async function readUpstream(upstream: string): Promise<Upstream> {
  const hit = cache.get(upstream);
  if (hit && Date.now() - hit.at < CACHE_MS) return { status: 200, body: hit.body };
  try {
    const response = await fetch(upstream, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    const type = response.headers.get('content-type') ?? '';
    if (!type.startsWith('application/json')) return { status: 502 };
    const body = Buffer.from(await response.arrayBuffer());
    if (response.ok) cache.set(upstream, { at: Date.now(), body });
    return { status: response.status, body };
  } catch {
    return { status: 502 };
  }
}

async function forward(
  upstream: string,
  req: IncomingMessage,
  res: ServerResponse
) {
  const answer = await readUpstream(upstream);
  res.statusCode = answer.status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader(
    'cache-control',
    answer.status === 200 ? 'public, max-age=60' : 'no-store'
  );
  if (!('body' in answer) || req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(answer.body);
}

function middleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const decision = decidePublicProxy(req.url, req.method);
    if (decision.kind === 'pass') return next();
    if (decision.kind === 'refuse') {
      res.statusCode = decision.status;
      res.end();
      return;
    }
    forward(decision.upstream, req, res).catch(next);
  };
}

/**
 * Explore's read path to quewd.com's public catalog and portfolio, on the
 * page's own origin (quewd.com sends no CORS headers). Runs in both the dev
 * server and `vite preview`, which serves the :3009 cloud build.
 */
export function quewdPublicProxy(): Plugin {
  return {
    name: 'quewd-public-proxy',
    configureServer(server) {
      server.middlewares.use(middleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware());
    },
  };
}
