/** Fixed upstreams for the standalone Vite development proxy. */
export const DEVELOPMENT_PROXY_TARGETS = {
  gateway: 'https://dev-gateway.quewd.com',
  websocket: 'https://services-dev.quewd.com',
  static: 'https://static-file-service-dev.quewd.com',
  pdf: 'https://pdf-service-dev.quewd.com',
  sync: 'https://sync-service-dev3.quewd.invalid',
  editing: 'https://ai-editing-worker-dev.quewd.invalid',
  // The machine's local LGTM collector (`just run_local` starts it).
  otlp: 'http://localhost:4318',
} as const;

export const DEVELOPMENT_PROXY_PREFIX = '/__macro_dev';

/** Keep hosted development APIs on the page origin, including workers and WS. */
export function developmentProxyUrl(url: string): string {
  if (
    (import.meta.env.VITE_DEV_PROXY !== true &&
      import.meta.env.VITE_DEV_PROXY !== 'true') ||
    !globalThis.location?.origin
  )
    return url;
  const parsed = new URL(url);
  const httpOrigin = parsed.origin.replace(/^ws/, 'http');
  const target = Object.entries(DEVELOPMENT_PROXY_TARGETS).find(
    ([, origin]) => origin === httpOrigin
  );
  if (!target) return url;
  const pageOrigin = parsed.protocol.startsWith('ws')
    ? globalThis.location.origin.replace(/^http/, 'ws')
    : globalThis.location.origin;
  const path = parsed.pathname === '/' ? '' : parsed.pathname;
  return `${pageOrigin}${DEVELOPMENT_PROXY_PREFIX}/${target[0]}${path}${parsed.search}${parsed.hash}`;
}
