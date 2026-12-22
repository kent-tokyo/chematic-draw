import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

// https://vitejs.dev/config
export default defineConfig(({ mode }) => {
  const isPlayground = mode === 'playground';
  return {
  root: isPlayground ? resolve(rootDir, '..') : rootDir,
  plugins: [topLevelAwait(), wasm()],
  // The packaged Electron renderer is loaded from a file:// URL. Absolute
  // asset URLs (/) resolve against the filesystem and leave a blank window;
  // relative URLs work for both the packaged app and the standalone Vite
  // renderer E2E server.
  base: './',
  build: {
    // electron-forge's Vite plugin owns the production renderer directory
    // for the Electron build (.vite/renderer/<name>). Overriding it with
    // dist/ leaves main.js packaged without the renderer bundle. Playground
    // is the standalone build and intentionally keeps its site/ output.
    ...(isPlayground ? { outDir: resolve(rootDir, 'site') } : {}),
    rollupOptions: {
      input: isPlayground
        ? resolve(rootDir, '../playground/index.html')
        : { main: resolve(rootDir, 'index.html'), playground: resolve(rootDir, 'playground.html') },
    },
    // The browser build must also run in Firefox and Safari. The desktop
    // renderer continues to target the Chromium bundled with Electron.
    target: isPlayground ? ['chrome111', 'firefox128', 'safari16.4'] : 'chrome152',
  },
  resolve: {
    alias: {
      '@': '/src',
      react: resolve(rootDir, 'node_modules/react'),
      'react-dom': resolve(rootDir, 'node_modules/react-dom'),
    },
  },
  esbuild: {
    loader: 'tsx',
    include: /src\/.*\.tsx?$/,
    exclude: [],
  },
  optimizeDeps: {
    exclude: ['chem_wasm'],
    esbuildOptions: {
      loader: {
        '.ts': 'tsx',
        '.tsx': 'tsx',
      },
    },
  },
  server: {
    // Fixed, not Vite's auto-increment-on-conflict default: playwright.config.ts's
    // webServer.url/baseURL hardcode this port, so a silent drift to 5174+ would
    // reproduce the exact "E2E tests time out waiting for the wrong port" bug
    // this comment is next to the fix for.
    port: 5173,
    strictPort: true,
    fs: {
      allow: ['../..'],
    },
  },
  };
});
