/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        commitlint.config.js
 * @description Conventional Commits rules with the repository scope list.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [2, 'always', ['api', 'web', 'bench', 'infra', 'docs', 'ci', 'deps', 'e2e']],
    'subject-case': [2, 'never', ['upper-case', 'pascal-case', 'start-case']],
    'body-max-line-length': [1, 'always', 120],
  },
};
