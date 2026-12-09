import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      // Node runtime globals (process, Buffer, fetch, performance, timers, URL, ...).
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
      'prefer-const': 'error',
      'no-var': 'error',
      'eqeqeq': ['error', 'always'],
      'curly': ['error', 'multi-line'],
      'no-throw-literal': 'error',
    }
  },
  {
    // The recorders, detectors and demo engines run Playwright page.evaluate()
    // callbacks, whose bodies execute in the browser (document, window, history,
    // MutationObserver, ...). Those globals are real in the code that lives here.
    files: ['src/**/*.js', 'bin/**/*.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    ignores: [
      'node_modules/',
      'dist/',
      'build/',
      'coverage/',
      'ui/dist/',
      '*.min.js'
    ]
  }
];
