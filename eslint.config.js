// ESLint finds likely bugs and bad patterns. This is the "flat config" format (ESLint 9):
// a list of rule sets, applied in order, each optionally limited to some files.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // Never lint generated output or dependencies.
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/*.tsbuildinfo'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Allow intentionally unused arguments when prefixed with "_".
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  // Node globals (process, console...) for config files, scripts and Node-side packages.
  {
    files: ['*.config.{js,ts}', 'packages/*/scripts/**', 'packages/{cli,mcp-server}/**'],
    languageOptions: { globals: globals.node },
  },
  // Browser code outside the studio: the viewer, <diagram-view> and the hosted site.
  {
    files: [
      'packages/embed/browser/**/*.ts',
      'packages/mcp-server/app/**/*.ts',
      'apps/site/**/*.ts',
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['apps/site/vite.config.ts', 'apps/site/scripts/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  // React rules for the studio app, which runs in the browser.
  {
    files: ['apps/studio/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: reactHooks.configs.recommended.rules,
  },
  // Turn off style rules that Prettier handles, so the two tools never disagree.
  prettier,
);
