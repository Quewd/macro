import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { createAppViteConfig } from './vite.base.ts';

// The wasm pkgs are gitignored (`just build-wasm`). A build without them
// ships a bundle whose graphql cache 404s at /wasm/cache_wasm.js, so chats,
// lists and the sidebar never load. Fail the build instead of shipping that.
const REQUIRED_WASM = [
  'src/lib/graphql-cache/wasm/cache_wasm.js',
  'src/lib/core/agent-fold/wasm/agent_fold.js',
];

const base = createAppViteConfig();
const config = defineConfig(base);
const missing = REQUIRED_WASM.filter(
  (p) => !existsSync(fileURLToPath(new URL(p, import.meta.url)))
);
if (missing.length && process.argv.includes('build')) {
  throw new Error(
    `Missing gitignored wasm pkg(s): ${missing.join(', ')}. Run \`just build-wasm\` or copy them from a built worktree before building.`
  );
}

export default config;
