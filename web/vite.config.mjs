import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const webDir = fileURLToPath(new URL('.', import.meta.url));

/** Emit sw.js with the list of files the app needs to start. */
function offlinePlugin() {
  return {
    name: 'chematic-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      // The PDF converter and fonts are large; they are cached when first used.
      const files = Object.keys(bundle).filter((name) => !/\.(?:ttf|map)$|pdf_wasm_bg|names_wasm_bg/.test(name)).sort();
      const pages = files.filter((name) => name.endsWith('index.html'));
      const urls = [...pages.map((name) => `./${name.slice(0, -'index.html'.length)}`), ...files];
      const version = createHash('sha256');
      for (const name of files) version.update(name).update(name.endsWith('.html') ? String(bundle[name].source) : '');
      const source = readFileSync(resolve(webDir, 'offline/sw.js'), 'utf8')
        .replace('__VERSION__', version.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(urls));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  root: resolve(webDir, '..'),
  base: './',
  plugins: [topLevelAwait(), wasm(), offlinePlugin()],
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
