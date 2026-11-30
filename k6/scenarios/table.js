/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        table.js
 * @description Reads the two round files written by compare.js and prints the side-by-side comparison; sends no request.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/* global __ENV, open */
import { compareRounds, NOTE } from '../lib/report.js';

const SAFE = /^\/results\/k6\/[A-Za-z0-9._-]+\.json$/;
for (const name of ['POLLING_FILE', 'EVENTS_FILE', 'OUT_FILE']) {
  if (!SAFE.test(__ENV[name] || '')) {
    throw new Error(`${name}: esperado /results/k6/<nome>.json`);
  }
}

const polling = JSON.parse(open(__ENV.POLLING_FILE));
const events = JSON.parse(open(__ENV.EVENTS_FILE));

export const options = { vus: 1, iterations: 1 };

export default function () {}

export function handleSummary() {
  const cmp = compareRounds(polling, events);
  const doc = {
    schemaVersion: 1,
    indicative: true,
    note: NOTE,
    reductionPercent: cmp.reductionPercent,
    expectedReductionPercent: cmp.expectedReductionPercent,
    polling,
    events,
  };
  return { stdout: `\n${cmp.text}`, [__ENV.OUT_FILE]: JSON.stringify(doc, null, 2) };
}
