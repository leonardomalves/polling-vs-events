/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        errors.test.ts
 * @description Problem body shape and dependency-error classification.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { buildProblem, ERROR_CODES, isDependencyError } from '../../src/http/errors.js';

describe('buildProblem', () => {
  it('produces an RFC 9457 body with urn type, status and code for every code', () => {
    for (const code of ERROR_CODES) {
      const p = buildProblem(code, 'rid');
      expect(p.type).toBe(`urn:pve:error:${code}`);
      expect(p.code).toBe(code);
      expect(p.requestId).toBe('rid');
      expect(p.status).toBeGreaterThanOrEqual(400);
    }
  });

  it('maps statuses as in docs/03 section 3', () => {
    const expected: Record<string, number> = {
      validation_error: 400,
      invalid_cursor: 400,
      not_found: 404,
      version_conflict: 409,
      invalid_transition: 409,
      payload_too_large: 413,
      unsupported_media_type: 415,
      sse_capacity_exceeded: 503,
      dependency_unavailable: 503,
      internal_error: 500,
    };
    for (const code of ERROR_CODES)
      expect(buildProblem(code, undefined).status).toBe(expected[code]);
  });
});

describe('isDependencyError', () => {
  it('recognizes connection, timeout and shutdown failures', () => {
    expect(isDependencyError({ code: 'ECONNREFUSED' })).toBe(true);
    expect(isDependencyError({ code: '57014' })).toBe(true); // statement timeout
    expect(isDependencyError({ code: '08006' })).toBe(true);
    expect(isDependencyError({ code: '57P01' })).toBe(true);
    expect(isDependencyError(new Error('timeout exceeded when trying to connect'))).toBe(true);
    expect(isDependencyError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(
      isDependencyError({ errors: [{ code: 'ECONNREFUSED' }, { code: 'ECONNREFUSED' }] }),
    ).toBe(true);
  });

  it('does not classify logic errors as dependency failures', () => {
    expect(isDependencyError(new Error('boom'))).toBe(false);
    expect(isDependencyError({ code: '23514' })).toBe(false); // check violation
    expect(isDependencyError(null)).toBe(false);
    expect(isDependencyError('x')).toBe(false);
  });
});
