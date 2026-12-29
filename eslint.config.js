import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist', 'coverage']),
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { AbortSignal: 'readonly', Request: 'readonly', Response: 'readonly', URL: 'readonly' } },
  },
  {
    // stdout carries the MCP protocol on the stdio transport, so stray logging breaks clients.
    files: ['src/**/*.ts'],
    rules: { 'no-console': ['error', { allow: ['error'] }] },
  },
);
