import { DEV_MODE_ENV, LOCAL_ONLY } from '@core/constant/featureFlags';
import { createSignal } from 'solid-js';

export const tabTitleSignal = createSignal<string | undefined>();

/**
 * The public site's exact hosts: their tab says Quewd, whatever the build
 * mode. Other quewd.com subdomains (staging, v2) keep their marker.
 */
const PUBLIC_HOSTS = new Set(['quewd.com', 'www.quewd.com', 'app.quewd.com']);
function isPublicHost(hostname: string): boolean {
  return PUBLIC_HOSTS.has(hostname);
}

/** A tab-title marker for dev and local builds, never on the public site. */
export function envTitlePrefix(env: {
  local: boolean;
  dev: boolean;
  hostname: string;
  port: string;
}): string {
  if (isPublicHost(env.hostname)) return '';
  if (env.local) {
    if (env.port && env.port !== '3000') return `[L:${env.port.slice(-1)}] `;
    return '[L] ';
  }
  return env.dev ? '[D] ' : '';
}

const ENV_PREFIX = envTitlePrefix({
  local: LOCAL_ONLY,
  dev: DEV_MODE_ENV,
  hostname: window.location.hostname,
  port: window.location.port,
});

export function formatTabTitle(title: string | undefined) {
  if (title) return `${ENV_PREFIX}Quewd - ${title}`;
  return `${ENV_PREFIX}Quewd`;
}
