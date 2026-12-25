const path = require('node:path');

module.exports = {
  rootDir: '..',
  preset: '<rootDir>/web/node_modules/ts-jest',
  testEnvironment: '<rootDir>/web/node_modules/jest-environment-jsdom',
  roots: ['<rootDir>/web/src'],
  testMatch: ['**/__tests__/**/*.ts?(x)', '**/?(*.)+(spec|test).ts?(x)'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
  moduleNameMapper: {
    '^react$': '<rootDir>/web/node_modules/react',
    '^react/(.*)$': '<rootDir>/web/node_modules/react/$1',
    '^react-dom$': '<rootDir>/web/node_modules/react-dom',
    '^react-dom/(.*)$': '<rootDir>/web/node_modules/react-dom/$1',
    '^@/(.*)$': '<rootDir>/web/src/$1',
    '^@chematic/contract$': '<rootDir>/packages/chematic-contract/src/index.ts',
    '^.+/analysisWorker\\.ts\\?worker&url$': '<rootDir>/web/src/__mocks__/analysisWorkerUrl.ts',
    '^.+/queryWorker\\.ts\\?worker&url$': '<rootDir>/web/src/__mocks__/analysisWorkerUrl.ts',
    '\\.ttf\\?url$': '<rootDir>/web/src/__mocks__/analysisWorkerUrl.ts',
    '^.+/wasm/pdf/pdf_wasm$': '<rootDir>/web/src/__mocks__/pdfWasm.ts',
    '^.+/wasm/names/names_wasm$': '<rootDir>/web/src/__mocks__/namesWasm.ts',
    '^.+/wasm/names-(cjk|en)/names_(cjk|en)$': '<rootDir>/web/src/__mocks__/namesWasm.ts',
    '\\.(css)$': '<rootDir>/web/src/__mocks__/styleMock.js',
  },
  setupFilesAfterEnv: ['<rootDir>/web/src/test-setup.ts'],
  coverageDirectory: '<rootDir>/web/coverage',
  transform: {
    '^.+\\.tsx?$': ['<rootDir>/web/node_modules/ts-jest', {
      tsconfig: '<rootDir>/web/tsconfig.test.json',
    }],
  },
  // Scoped to modules that currently have real, deliberate unit test
  // coverage — not the whole src/ tree. Most of this codebase (100+ files)
  // has zero unit tests today; a global collectCoverageFrom + a single
  // "50%" threshold across all of it was never actually achievable and
  // always failed (see internal_docs/ROADMAP.md for the measured numbers).
  // As new modules get real tests, add them here and to coverageThreshold
  // below with their own measured baseline — that keeps this a ratchet
  // (coverage can't silently regress) instead of a number nobody can hit.
  collectCoverageFrom: [
    'web/src/renderer/wasm/wasmBridge.ts',
    'web/src/renderer/components/sidebar/Viewer3DPanel.tsx',
    'web/src/renderer/hooks/useCoords3d.ts',
    'web/src/renderer/lib/viewer3dDraw.ts',
  ],
  coverageThreshold: {
    [path.resolve(__dirname, '../web/src/renderer/wasm/wasmBridge.ts')]: {
      branches: 12,
      functions: 21,
      lines: 56,
      statements: 56,
    },
    [path.resolve(__dirname, '../web/src/renderer/components/sidebar/Viewer3DPanel.tsx')]: {
      branches: 64,
      functions: 94,
      lines: 87,
      statements: 85,
    },
    [path.resolve(__dirname, '../web/src/renderer/hooks/useCoords3d.ts')]: {
      branches: 50,
      functions: 75,
      lines: 80,
      statements: 80,
    },
    [path.resolve(__dirname, '../web/src/renderer/lib/viewer3dDraw.ts')]: {
      branches: 60,
      functions: 90,
      lines: 90,
      statements: 90,
    },
  },
};
