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
 * The page create control reads the signed-in shell (foreground page, launcher
 * entries, calendar and CRM openers); the fixture supplies them.
 */
const PAGE_CREATE_SOURCES = new Set([
  './use-mobile-nav',
  '@app/features/command/Launcher',
  '@app/features/calendar-view/components/use-open-event-composer',
  '@app/features/calendar-view/open-calendar-event',
  '@app/features/crm/creation-adapter',
  '@service-storage/crm-access-authority',
]);

function pageCreateStandIns(): Plugin {
  return {
    name: 'keyboard-sheets-page-create',
    enforce: 'pre',
    resolveId(source, importer) {
      if (
        PAGE_CREATE_SOURCES.has(source) &&
        importer?.endsWith('MobilePageCreateButton.tsx')
      )
        return `${directory}page-create-stubs.ts`;
    },
  };
}

/** Phone-website keyboard, safe-area and Back behaviour, with no services behind them. */
export default defineConfig({
  root: directory,
  cacheDir: `${directory}/.vite`,
  plugins: [
    pageCreateStandIns(),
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
