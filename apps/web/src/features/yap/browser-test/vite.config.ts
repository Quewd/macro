import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import solidSvg from 'vite-plugin-solid-svg';
import tsconfigPaths from 'vite-tsconfig-paths';

const directory = fileURLToPath(new URL('.', import.meta.url));
const web = fileURLToPath(new URL('../../../../', import.meta.url));
const workspace = fileURLToPath(new URL('../../../../../../', import.meta.url));

/**
 * The real Yap menu, panel, fidelity guard and row readers over a page of
 * conversation rows. Only the model call is a stand-in (models.stub.ts): no
 * model key reaches a browser test.
 */
export default defineConfig({
  root: directory,
  cacheDir: `${directory}/.vite`,
  plugins: [
    solid(),
    solidSvg({ defaultAsComponent: true }),
    tsconfigPaths({ projects: [`${web}/tsconfig.json`] }),
    tailwind(),
  ],
  resolve: {
    dedupe: ['solid-js'],
    alias: [
      { find: 'loro-crdt', replacement: 'loro-crdt/base64' },
      {
        find: /^(\.\.\/core\/models|.*\/yap\/core\/models)$/,
        replacement: `${directory}/models.stub.ts`,
      },
    ],
  },
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
  server: {
    host: '127.0.0.1',
    port: 3114,
    strictPort: true,
    fs: { allow: [workspace] },
  },
});
