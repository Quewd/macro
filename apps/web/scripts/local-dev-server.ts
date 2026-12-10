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
        { target, ws: true, xfwd: true, changeOrigin: true },
      ])
    ),
  };
}
