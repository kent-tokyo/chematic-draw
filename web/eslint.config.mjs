import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**', 'dist-cli/**', 'test-results/**', 'playwright-report/**', 'src/wasm/pkg/**', 'src/renderer/wasm/pkg-node/**', 'src/wasm/pdf/**', 'src/renderer/wasm/pdf-node/**', 'src/wasm/names/**', 'src/renderer/wasm/names-node/**', 'src/wasm/names-cjk/**', 'src/wasm/names-en/**', 'src/renderer/wasm/names-cjk-node/**', 'src/renderer/wasm/names-en-node/**'] },
  tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      ...reactHooks.configs.recommended.rules,
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
);
