/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        check-bundle-size.mjs
 * @description Build gate (US-007-CA-08, ADR 0008): initial JS up to 130 kB gzip, initial CSS up to 8 kB gzip, cascade layer order first, no source maps, no inline code.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** Budgets in bytes of gzip output (1 kB = 1000 bytes, the unit Vite reports). */
export const BUDGET = { jsBytes: 130_000, cssBytes: 8_000 };

export const LAYERS = ['reset', 'tokens', 'base', 'primitives', 'components', 'charts'];

/** Layer names in order of first appearance (statement or block): that is the cascade order the browser uses. */
export function layerOrder(css) {
  const seen = [];
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of plain.matchAll(/@layer\s+([^;{}]+?)\s*[;{]/g)) {
    for (const name of (m[1] ?? '').split(',')) {
      const clean = name.trim();
      if (clean !== '' && !seen.includes(clean)) seen.push(clean);
    }
  }
  return seen;
}

/** Files the HTML loads before the first paint: module scripts, modulepreloads and stylesheets. */
export function initialAssets(html) {
  const js = new Set();
  const css = new Set();
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) ?? []) {
    const src = /\b(?:src|href)="([^"]+)"/i.exec(tag)?.[1];
    if (src === undefined || /^https?:\/\//i.test(src)) continue;
    const rel = /\brel="([^"]+)"/i.exec(tag)?.[1];
    if (/^<script/i.test(tag) && /\btype="module"/i.test(tag)) js.add(src);
    else if (rel === 'modulepreload') js.add(src);
    else if (rel === 'stylesheet') css.add(src);
  }
  return { js: [...js], css: [...css] };
}

export function gzipSize(buffer) {
  return gzipSync(buffer).length;
}

/** Static imports of a module chunk ("from './x.js'" and bare "import './x.js'") that live in the same folder. */
export function staticImports(source) {
  const found = new Set();
  for (const m of source.matchAll(
    /(?:^|[;}\s])(?:import|export)\s*(?:[^'"()]*?from\s*)?["'](\.\/[^"']+\.js)["']/g,
  )) {
    if (m[1] !== undefined) found.add(m[1]);
  }
  return [...found];
}

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

const kb = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;

/** Pure check over a built folder: returns the measurements and the list of violations. */
export function checkDist(dist) {
  const problems = [];
  const indexPath = join(dist, 'index.html');
  if (!existsSync(indexPath)) return { problems: [`${indexPath} not found: run the build first`] };
  const html = readFileSync(indexPath, 'utf8');
  const toPath = (ref) => join(dist, ref.replace(/^\//, ''));

  const initial = initialAssets(html);
  // a module chunk also pulls its static imports before it can run: count them as initial
  const jsFiles = new Set(initial.js.map(toPath));
  const queue = [...jsFiles];
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined || !existsSync(file)) continue;
    for (const rel of staticImports(readFileSync(file, 'utf8'))) {
      const dep = join(dirname(file), rel);
      if (!jsFiles.has(dep)) {
        jsFiles.add(dep);
        queue.push(dep);
      }
    }
  }

  const sum = (files) =>
    [...files].reduce((total, f) => (existsSync(f) ? total + gzipSize(readFileSync(f)) : total), 0);
  const cssFiles = initial.css.map(toPath);
  const jsBytes = sum(jsFiles);
  const cssBytes = sum(cssFiles);

  if (initial.js.length === 0) problems.push('index.html loads no module script');
  if (jsBytes > BUDGET.jsBytes) {
    problems.push(
      `initial JavaScript is ${kb(jsBytes)} gzip, over the ${kb(BUDGET.jsBytes)} budget`,
    );
  }
  if (cssBytes > BUDGET.cssBytes) {
    problems.push(`initial CSS is ${kb(cssBytes)} gzip, over the ${kb(BUDGET.cssBytes)} budget`);
  }

  // the browser takes the layer order from the first @layer it sees: tokens.css must come first
  const first = cssFiles[0];
  if (first !== undefined && existsSync(first)) {
    const order = layerOrder(readFileSync(first, 'utf8'));
    if (order.slice(0, LAYERS.length).join() !== LAYERS.join()) {
      problems.push(
        `cascade layers appear as [${order.join(', ')}], expected [${LAYERS.join(', ')}] (import tokens.css first in main.tsx)`,
      );
    }
  } else {
    problems.push('index.html links no stylesheet');
  }

  // CSP: no inline script, no style attribute in the HTML
  if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(html))
    problems.push('index.html has an inline <script>');
  if (/\sstyle="/i.test(html)) problems.push('index.html has an inline style attribute');

  const files = listFiles(dist);
  const maps = files.filter((f) => f.endsWith('.map'));
  if (maps.length > 0)
    problems.push(`source maps in the build: ${maps.map((f) => f.replace(dist, '')).join(', ')}`);
  const linked = files.filter(
    (f) => /\.(js|css)$/.test(f) && /sourceMappingURL=/.test(readFileSync(f, 'utf8')),
  );
  if (linked.length > 0)
    problems.push(
      `sourceMappingURL comment in: ${linked.map((f) => f.replace(dist, '')).join(', ')}`,
    );

  const lazyJs = files
    .filter((f) => f.endsWith('.js') && !jsFiles.has(f))
    .reduce((total, f) => total + gzipSize(readFileSync(f)), 0);
  const lazyCss = files
    .filter((f) => f.endsWith('.css') && !cssFiles.includes(f))
    .reduce((total, f) => total + gzipSize(readFileSync(f)), 0);
  const fonts = files.filter((f) => /\.woff2?$/.test(f));

  return { problems, jsBytes, cssBytes, lazyJs, lazyCss, fonts: fonts.length };
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const arg = process.argv.find((a) => a.startsWith('--dist='));
  const dist = resolve(here, arg === undefined ? '../dist' : arg.slice('--dist='.length));
  const result = checkDist(dist);
  if (result.jsBytes !== undefined) {
    process.stdout.write(
      [
        `initial JS   ${kb(result.jsBytes)} gzip (budget ${kb(BUDGET.jsBytes)})`,
        `initial CSS  ${kb(result.cssBytes)} gzip (budget ${kb(BUDGET.cssBytes)})`,
        `on demand    JS ${kb(result.lazyJs)} and CSS ${kb(result.lazyCss)} gzip, ${result.fonts} font file(s)`,
        '',
      ].join('\n'),
    );
  }
  if (result.problems.length > 0) {
    process.stderr.write(
      `bundle check FAILED:\n${result.problems.map((p) => `  - ${p}`).join('\n')}\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write('bundle check passed\n');
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
