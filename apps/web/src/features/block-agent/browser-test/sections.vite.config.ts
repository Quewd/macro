import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import base from './vite.config.ts';

const directory = fileURLToPath(new URL('.', import.meta.url));

/** The sections fixture swaps the app's notification and action plumbing for stubs. */
export default mergeConfig(base, {
  resolve: {
    alias: [
      {
        find: /^@app\/features\/next-soup\/actions$/,
        replacement: `${directory}/sections-actions-stub.ts`,
      },
      {
        find: /^@service-cognition\/client$/,
        replacement: `${directory}/sections-cognition-stub.ts`,
      },
      {
        find: /^@components\/app\/GlobalAppState$/,
        replacement: `${directory}/sections-global-stub.ts`,
      },
    ],
  },
});
