/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        release-notes.mjs
 * @description Prints the CHANGELOG.md section of a given version (Keep a Changelog format) to stdout.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) {
  console.error('usage: node scripts/release-notes.mjs <version>');
  process.exit(2);
}

const lines = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split('\n');
const header = new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\]`);
const start = lines.findIndex((l) => header.test(l));
if (start === -1) {
  console.error(`version ${version} not found in CHANGELOG.md`);
  process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && /^## \[/.test(l));
if (end === -1) end = lines.length;
process.stdout.write(
  lines
    .slice(start + 1, end)
    .join('\n')
    .trim() + '\n',
);
