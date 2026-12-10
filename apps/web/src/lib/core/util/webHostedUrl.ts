import { isTauri } from './platform';

/**
 * Origin that serves the build's `web-hosted/` files (tutorial videos) to
 * native builds. quewd.com does not publish `/app/web-hosted/` yet (it answers
 * 404), so native builds keep loading the copies on the existing web deploy.
 * Set `VITE_QUEWD_ASSET_ORIGIN` once a Quewd web deploy serves these files.
 */
function webHostedOrigin(): string {
  const configured = import.meta.env.VITE_QUEWD_ASSET_ORIGIN;
  if (configured) return configured;
  return import.meta.env.MODE === 'development'
    ? 'https://dev.macro.com'
    : 'https://macro.com';
}

/**
 * The URL to load an imported file that the build writes to `web-hosted/`
 * (videos; see `assetFileNames` in `vite.base.ts`). Native bundles leave that
 * directory out, so a native build loads the copy the web deploy published;
 * file names carry a content hash, so it is the same file. The dev server
 * serves these files itself. Shared links use `getWebOrigin` (quewd.com);
 * these asset loads do not.
 */
export function webHostedUrl(url: string): string {
  if (import.meta.env.DEV || !isTauri()) return url;
  return new URL(url, webHostedOrigin()).href;
}
