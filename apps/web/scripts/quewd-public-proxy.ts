import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import {
  QUEWD_PUBLIC_PATHS,
  QUEWD_PUBLIC_PROXY_PREFIX,
} from '../src/features/explore/core/public-proxy';

const UPSTREAM = 'https://quewd.com';

export type PublicProxyDecision =
  | { kind: 'pass' }
  | { kind: 'refuse'; status: 404 | 405 }
  | { kind: 'forward'; upstream: string };

/**
 * What the proxy does with a request: requests outside its prefix pass on;
 * inside it only a GET (or HEAD) of an allow-listed path is forwarded, with
 * its query string; everything else is refused.
 */
export function decidePublicProxy(
  url: string | undefined,
  method: string | undefined
): PublicProxyDecision {
  if (!url?.startsWith(`${QUEWD_PUBLIC_PROXY_PREFIX}/`)) return { kind: 'pass' };
  const rest = url.slice(QUEWD_PUBLIC_PROXY_PREFIX.length);
  const parsed = new URL(rest, UPSTREAM);
  if (parsed.origin !== UPSTREAM || !QUEWD_PUBLIC_PATHS.includes(parsed.pathname))
    return { kind: 'refuse', status: 404 };
  if (method !== 'GET' && method !== 'HEAD')
    return { kind: 'refuse', status: 405 };
  return { kind: 'forward', upstream: `${UPSTREAM}${parsed.pathname}${parsed.search}` };
}

async function forward(
  upstream: string,
  req: IncomingMessage,
  res: ServerResponse
) {
  try {
    // No cookies or auth cross: the public endpoints answer every viewer alike.
    const response = await fetch(upstream, {
      method: req.method,
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    res.statusCode = response.status;
    res.setHeader(
      'content-type',
      response.headers.get('content-type') ?? 'application/json'
    );
    res.setHeader('cache-control', 'public, max-age=60');
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
  } catch {
    res.statusCode = 502;
    res.end();
  }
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
