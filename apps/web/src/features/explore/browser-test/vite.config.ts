import { defineConfig } from 'vite';
import { createAppViteConfig } from '../../../../vite.base';

export default defineConfig(async (environment) => {
  const base = await createAppViteConfig()(environment);
  return {
    ...base,
    server: { ...base.server, host: '127.0.0.1' },
    cacheDir: 'node_modules/.vite-explore-tests',
    optimizeDeps: {
      ...base.optimizeDeps,
      entries: ['src/features/explore/browser-test/explore.html'],
    },
  };
});
