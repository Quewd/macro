import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import solidSvg from 'vite-plugin-solid-svg';
import tsconfigPaths from 'vite-tsconfig-paths';

const directory = fileURLToPath(new URL('.', import.meta.url));
const webDirectory = fileURLToPath(new URL('../../../../', import.meta.url));
const source = (path: string) => `${webDirectory}src/${path}`;
const STUBS: Record<string, string> = {
  [source('features/block-browser/queries/browser-bridge.ts')]:
    `${directory}stubs/browser-bridge.ts`,
  [source('lib/core/context/quickAccess/index.ts')]:
    `${directory}stubs/quick-access.ts`,
  [source('features/agents-view/queries/agent-roster-source.ts')]:
    `${directory}stubs/agent-roster-source.ts`,
};

// The desktop shell's native browser, the app-wide file list and the agent
// roster, replaced by in-memory stand-ins; the browser
// records what the panel asked of it.
export default defineConfig({
  root: directory,
  cacheDir: `${directory}/.vite`,
  plugins: [
    {
      name: 'browser-bridge-stub',
      enforce: 'pre',
      async resolveId(source, importer, options) {
        const resolved = await this.resolve(source, importer, {
          ...options,
          skipSelf: true,
        });
        return (resolved && STUBS[resolved.id]) ?? resolved;
      },
    },
    tailwindcss(),
    solid(),
    solidSvg({ defaultAsComponent: true }),
    tsconfigPaths({ projects: [`${webDirectory}/tsconfig.json`] }),
  ],
  resolve: { dedupe: ['solid-js'] },
  server: { host: '127.0.0.1', strictPort: true },
});
