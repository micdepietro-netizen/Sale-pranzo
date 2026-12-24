import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'web/dist/', 'coverage/', 'android/', 'server/', 'local-only/'] },
  js.configs.recommended,
  {
    files: ['web/src/**/*.{js,jsx}', 'web/build.mjs', 'web/test/**/*.js', 'web/tests/**/*.js', 'web/tests/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'smart'],
      'prefer-const': 'error',
    },
  },
  {
    files: ['web/tests/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser },
    },
  },
];
