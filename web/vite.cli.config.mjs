import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// `npm run build:cli`: dist-cli/chematic-draw.cjs beside the Node build of the chemistry WASM.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [{
    name: 'chematic-cli-wasm',
    enforce: 'pre',
    resolveId(id) {
      return id.endsWith('/wasm/pkg') ? { id: './wasm/chem_wasm.js', external: true } : null;
    },
  }],
  publicDir: false,
  build: {
    ssr: 'src/cli/main.ts',
    outDir: 'dist-cli',
    emptyOutDir: false,
    target: 'node20',
    rollupOptions: { output: { format: 'cjs', entryFileNames: 'chematic-draw.cjs', banner: '#!/usr/bin/env node' } },
  },
});
