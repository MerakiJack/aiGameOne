// Lint: mostly here to catch names used without an import (no-undef) and dead code.
import js from '@eslint/js';
import globals from 'globals';

const rules = {
  ...js.configs.recommended.rules,
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
  'no-cond-assign': ['error', 'except-parens'],
};

export default [
  { ignores: ['vendor/**', 'node_modules/**', 'dist/**', '.vercel/**'] },
  { // the game: browser ES modules. three.js is a vendored global; `game` is the running GameApp
    files: ['js/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser, THREE: 'readonly', game: 'readonly' } },
    rules,
  },
  { files: ['sw.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: globals.serviceworker }, rules },
  { // serverless functions and tooling: Node
    files: ['api/**/*.js', 'tools/**/*.mjs', '*.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: globals.node },
    rules,
  },
  { // tests run in Node and reach into the page (page.evaluate bodies see the browser's globals)
    files: ['tests/**/*.mjs', 'tools/trailer.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node, ...globals.browser, THREE: 'readonly', game: 'readonly', IV: 'readonly' } },
    rules,
  },
];
