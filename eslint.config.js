import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
    rules: {
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': ['error', { destructuring: 'all' }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  { files: ['src/shared/**', 'src/worker/**'], languageOptions: { globals: globals.serviceworker } },
  { files: ['src/client/**', 'src/admin/**'], languageOptions: { globals: globals.browser } },
  {
    files: ['scripts/**', 'test/**', '*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
