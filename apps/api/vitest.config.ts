/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        vitest.config.ts
 * @description Vitest config for the unit and property suites, with v8 coverage enforced on src/domain.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 70, branches: 70, functions: 70, statements: 70 },
    },
  },
});
