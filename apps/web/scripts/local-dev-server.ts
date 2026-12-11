import { readFileSync, statSync } from 'node:fs';
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import type { ServerOptions } from 'vite';
import { quewdEnv } from './quewd-env';

/** The stack's backend address is server-only; browsers use the Vite origin. */
export function localDevServer(
  env: Record<string, string | undefined>
): Pick<ServerOptions, 'hmr' | 'proxy' | 'allowedHosts'> {
  // Browser dev follows the page's host, port and ws/wss protocol, including
  // reverse proxies. Native development can still supply its device host.
  const hmr: ServerOptions['hmr'] = env.TAURI_DEV_HOST
    ? { host: env.TAURI_DEV_HOST, protocol: 'ws' }
    : undefined;
  const target = quewdEnv(env, 'QUEWD_LOCAL_BACKEND_PROXY');
  if (!target) return { hmr };

  const routes = quewdEnv(env, 'QUEWD_LOCAL_BACKEND_ROUTES')?.split(',');
  if (
    !routes?.length ||
    routes.some((route) => !/^\/[a-z0-9-]+$/.test(route))
  ) {
    throw new Error(
      'QUEWD_LOCAL_BACKEND_ROUTES must list backend path prefixes'
    );
  }

  const hostname = quewdEnv(env, 'QUEWD_LOCAL_HOSTNAME');
  // A remote backend edge may admit this machine by a shared secret header
  // instead of its IP. The file is re-read when it changes, so rotating the
  // secret needs no restart; its value is never logged.
  const secretFile = quewdEnv(env, 'QUEWD_LOCAL_BACKEND_SECRET_FILE');
  // Reuse backend connections: without an agent every proxied request pays a
  // new TCP + TLS handshake, which costs ~150 ms per call to a remote backend.
  const agent = target.startsWith('https:')
    ? new HttpsAgent({ keepAlive: true, maxSockets: 64 })
    : new HttpAgent({ keepAlive: true, maxSockets: 64 });
  return {
    hmr,
    // The launcher calls hostname; localhost and IPs remain Vite defaults.
    // Like devHttps, also admit MagicDNS names, so the stack can be reached
    // through Tailscale Serve (https://<machine>.<tailnet>.ts.net:<port>).
    allowedHosts: [
      ...(hostname ? [hostname.toLowerCase()] : []),
      '.ts.net',
    ],
    proxy: Object.fromEntries(
      routes.map((route) => [
        // Include bare WebSocket paths, but not /authentic or /sync-other.
        `^${route}(?:/|\\?|$)`,
        // Use the backend hostname for TLS SNI/certificate verification;
        // xfwd still records the browser's original host.
        {
          target,
          ws: true,
          xfwd: true,
          changeOrigin: true,
          agent,
          configure: secretFile ? addEdgeSecret(secretFile) : undefined,
        },
      ])
    ),
  };
}

const EDGE_SECRET_HEADER = 'x-quewd-edge';

type ProxyConfigure = NonNullable<
  Extract<NonNullable<ServerOptions['proxy']>[string], object>['configure']
>;

function addEdgeSecret(file: string): ProxyConfigure {
  let cached: { mtimeMs: number; value: string } | undefined;
  const secret = (): string | undefined => {
    try {
      const { mtimeMs } = statSync(file);
      if (cached?.mtimeMs !== mtimeMs) {
        cached = { mtimeMs, value: readFileSync(file, 'utf8').trim() };
      }
      return cached.value || undefined;
    } catch {
      return undefined;
    }
  };
  return (proxy) => {
    const set = (req: { setHeader(name: string, value: string): void }) => {
      const value = secret();
      if (value) req.setHeader(EDGE_SECRET_HEADER, value);
    };
    proxy.on('proxyReq', set);
    proxy.on('proxyReqWs', set);
  };
}
