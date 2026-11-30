/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        eslint.config.js
 * @description Flat ESLint config; keeps the domain layers free of I/O imports.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', 'results/**', '**/node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // the domain cannot depend on I/O (docs/02, section 4)
    files: [
      'apps/api/src/domain/**',
      'apps/web/src/domain/**',
      'bench/src/stats/**',
      'bench/src/report/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            'pg',
            'ioredis',
            'fastify',
            'fastify/*',
            'undici',
            'node:fs',
            'node:net',
            'react',
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.tsx'],
    plugins: { react },
    rules: { 'react/no-danger': 'error' }, // T-08: no dangerouslySetInnerHTML
  },
  {
    files: ['bench/src/**', 'scripts/**', 'e2e/**'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', URL: 'readonly' },
    },
  },
);
