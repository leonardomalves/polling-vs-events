/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        alerts.test.ts
 * @description Keeps THRESHOLDS in step with infra/prometheus/alerts.yml (skipped when the file is not in the build context).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { THRESHOLDS } from '../domain/thresholds';

describe('THRESHOLDS mirror the alert rules', () => {
  it('uses the limits written in infra/prometheus/alerts.yml', () => {
    let alerts = '';
    try {
      // a path, not a URL: under jsdom the URL class is not the one node:fs accepts
      alerts = readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), '../../../../infra/prometheus/alerts.yml'),
        'utf8',
      );
    } catch {
      return; // the file is not part of the Docker build context of this package
    }
    expect(alerts).toContain('sse_clients_connected / sse_max_connections > 0.9');
    expect(alerts).toContain('sse_replay_buffer_size / sse_replay_max_events > 0.9');
    expect(alerts).toContain('db_pool_connections{state="waiting"} > 0');
    expect(alerts).toContain('events_published_total{result="error"}[1m]) > 0');
    expect(alerts).toContain('up{job="api"} == 0');
    expect(THRESHOLDS.sseCapacityPct.attentionAbove).toBe(90);
    expect(THRESHOLDS.replayFillPct.attentionAbove).toBe(90);
    expect(THRESHOLDS.poolWaiting.attentionAbove).toBe(0);
    expect(THRESHOLDS.publishErrorsLastMinute.attentionAbove).toBe(0);
    expect(THRESHOLDS.apiDownMs).toBe(30_000);
  });
});
