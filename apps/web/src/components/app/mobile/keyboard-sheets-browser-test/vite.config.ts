import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import solidPlugin from 'vite-plugin-solid';
import solidSvg from 'vite-plugin-solid-svg';
import tsconfigPaths from 'vite-tsconfig-paths';

const directory = fileURLToPath(new URL('.', import.meta.url));
const webDirectory = fileURLToPath(new URL('../../../../../', import.meta.url));
const workspaceDirectory = fileURLToPath(
  new URL('../../../../../../../', import.meta.url)
);

/**
 * The avatar reads the signed-in account's contexts; with no services behind
 * the fixture, a local stand-in draws it.
 */
function userIconStandIn(): Plugin {
  return {
    name: 'keyboard-sheets-user-icon',
    enforce: 'pre',
    resolveId(source, importer) {
      if (
        source === '@core/component/UserIcon' &&
        importer?.endsWith('mobile-web-menu-account.tsx')
      )
        return `${directory}user-icon.tsx`;
    },
  };
}

/** Phone-website keyboard, safe-area and Back behaviour, with no services behind them. */
export default defineConfig({
  root: directory,
  cacheDir: `${directory}/.vite`,
  plugins: [
    userIconStandIn(),
    solidPlugin(),
    solidSvg({ defaultAsComponent: true }),
    tsconfigPaths({ projects: [`${webDirectory}/tsconfig.json`] }),
    tailwind(),
  ],
  resolve: {
    dedupe: ['solid-js'],
    alias: { 'loro-crdt': 'loro-crdt/base64' },
  },
  optimizeDeps: { rolldownOptions: { transform: { target: 'esnext' } } },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    fs: { allow: [workspaceDirectory] },
  },
});
