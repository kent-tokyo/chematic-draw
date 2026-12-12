import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: resolve(webDir, '..'),
  base: './',
  plugins: [topLevelAwait(), wasm()],
  resolve: {
    alias: [
      { find: /^zustand$/, replacement: resolve(webDir, 'node_modules/zustand/esm/index.mjs') },
      { find: /^zustand\/vanilla$/, replacement: resolve(webDir, 'node_modules/zustand/esm/vanilla.mjs') },
      { find: /^zustand\/react$/, replacement: resolve(webDir, 'node_modules/zustand/esm/react.mjs') },
      { find: 'react', replacement: resolve(webDir, 'node_modules/react') },
      { find: 'react-dom', replacement: resolve(webDir, 'node_modules/react-dom') },
    ],
  },
  build: {
    outDir: resolve(webDir, 'dist'),
    emptyOutDir: true,
    rollupOptions: { input: [resolve(webDir, '../index.html'), resolve(webDir, '../playground/index.html')] },
    target: ['chrome111', 'firefox128', 'safari16.4'],
  },
});
