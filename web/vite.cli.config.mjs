import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// `npm run build:cli`: dist-cli/chematic-draw.cjs beside the Node build of the chemistry WASM.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [{
    name: 'chematic-cli-wasm',
    enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/wasm/pkg')) return { id: './wasm/chem_wasm.js', external: true };
      const names = /\/wasm\/(names(?:-cjk|-en)?)\/(names\w*)$/.exec(id);
      return names ? { id: `./${names[1]}/${names[2]}.js`, external: true } : null;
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
