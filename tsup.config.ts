import { defineConfig } from 'tsup';

const requireBanner =
  "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);";

export default defineConfig({
  splitting: true,
  // Bundle pure-JS runtime dependencies into dist chunks so NFS deployments avoid scanning thousands of node_modules files.
  // Keep WASM/native asset packages and source-verified skills external.
  noExternal: [/^(?!jq-wasm(?:\/|$)|parquet-wasm(?:\/|$)|skills(?:\/|$)|@aws-sdk\/client-s3(?:\/|$)).+/],
  external: ['jq-wasm', 'parquet-wasm', 'skills', '@aws-sdk/client-s3'],
  entry: { index: 'src/index.ts', 'ai-monitor': 'src/ai-monitor.ts', 'heari-cli-login': 'src/core/heari-cli-login.ts' },
  // ExcelJS is CommonJS and dynamically loads Node built-ins after it is bundled into ESM.
  banner: {
    js: requireBanner,
  },
});
