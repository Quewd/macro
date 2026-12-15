import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { createAppViteConfig } from './vite.base.ts';

// The wasm pkgs are gitignored (`just build-wasm`). A build without them
// ships a bundle whose graphql cache 404s at /wasm/cache_wasm.js, so chats,
// lists and the sidebar never load. Fail the build instead of shipping that.
const WASM_PKGS: Record<string, string> = {
  'src/lib/graphql-cache/wasm': 'cache_wasm',
  'src/lib/core/agent-fold/wasm': 'agent_fold',
  'src/lib/core/ai-engine/wasm': 'ai_engine',
  'src/lib/core/database-sql/wasm': 'database_sql',
  'src/lib/core/docx-engine/wasm': 'docx_engine',
  'src/lib/core/fig-engine/wasm': 'fig_engine',
  'src/lib/core/natural-time/wasm': 'natural_time',
  'src/lib/core/password-import/wasm': 'password_import_wasm',
  'src/lib/core/pptx-engine/wasm': 'pptx_engine',
  'src/lib/core/psd-engine/wasm': 'psd_engine',
};
const REQUIRED_WASM = Object.entries(WASM_PKGS).flatMap(([dir, name]) => [
  `${dir}/${name}.js`,
  `${dir}/${name}_bg.wasm`,
]);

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
