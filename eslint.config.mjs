import pixRecommendedConfig from '@1024pix/eslint-plugin/config';
import { defineConfig } from 'eslint/config';
import chaiExpect from 'eslint-plugin-chai-expect';
import mocha from 'eslint-plugin-mocha';
import nRecommendedConfig from 'eslint-plugin-n';
import tseslint from 'typescript-eslint';

export default defineConfig([
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  ...pixRecommendedConfig,
  nRecommendedConfig.configs['flat/recommended'],
  { languageOptions: { ecmaVersion: 2025, sourceType: 'module' } },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-console': 'error',
      'no-param-reassign': 'error',
      'no-empty-function': 'off',
      '@typescript-eslint/no-empty-function': 'error',
      'n/no-process-exit': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    // The download script is a command line tool: it reports to the console.
    files: ['scripts/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['tests/**/*.ts'],
    extends: [mocha.configs.recommended, chaiExpect.configs['recommended-flat']],
    rules: {
      'n/no-unpublished-import': 'off',
      'mocha/no-setup-in-describe': 'off',
    },
  },
]);
