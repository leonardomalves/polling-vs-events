/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        bundleCheck.test.ts
 * @description The build gate itself: budgets, cascade layer order, source maps and inline code are detected on a synthetic dist folder.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUDGET,
  checkDist,
  initialAssets,
  layerOrder,
  staticImports,
} from '../../scripts/check-bundle-size.mjs';

const dirs: string[] = [];

const HTML = `<!doctype html><html><head>
<script src="/theme-init.js"></script>
<script type="module" crossorigin src="/assets/index-a.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor-b.js">
<link rel="stylesheet" crossorigin href="/assets/index-a.css">
</head><body><div id="root"></div></body></html>`;

const GOOD_CSS =
  '@layer reset{*{box-sizing:border-box}}@layer tokens{:root{--a:1}}@layer base{body{margin:0}}@layer primitives{.a{color:red}}@layer components{.b{color:red}}@layer charts;';

/** Random text of `chars` characters: base64 of random bytes compresses to about 75% of its size. */
function noise(chars: number): string {
  return randomBytes(Math.ceil((chars * 3) / 4)).toString('base64');
}

function dist(files: Record<string, string>, html = HTML): string {
  const root = mkdtempSync(join(tmpdir(), 'pve-dist-'));
  dirs.push(root);
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), html);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body);
  return root;
}

const baseFiles = (): Record<string, string> => ({
  'assets/index-a.js': 'import"./vendor-b.js";console.log(1)',
  'assets/vendor-b.js': 'export const x=1;',
  'assets/index-a.css': GOOD_CSS,
});

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('check-bundle-size', () => {
  it('passes a build inside the budgets with the layers in order', () => {
    const result = checkDist(dist(baseFiles()));
    expect(result.problems).toEqual([]);
    expect(result.jsBytes).toBeLessThan(BUDGET.jsBytes);
  });

  it('fails when the initial JavaScript is over 130 kB gzip, counting static imports', () => {
    const files = baseFiles();
    files['assets/vendor-b.js'] = `export const x="${noise(200_000)}";`;
    const result = checkDist(dist(files));
    expect(result.problems.join('\n')).toMatch(
      /initial JavaScript is .* gzip, over the 130\.00 kB/,
    );
  });

  it('does not count chunks that load on demand', () => {
    const files = baseFiles();
    files['assets/lazy-c.js'] = `export const x="${noise(200_000)}";`;
    const result = checkDist(dist(files));
    expect(result.problems).toEqual([]);
    expect(result.lazyJs).toBeGreaterThan(BUDGET.jsBytes);
  });

  it('fails when the initial CSS is over 8 kB gzip', () => {
    const files = baseFiles();
    files['assets/index-a.css'] = `${GOOD_CSS}.x{content:"${noise(14_000)}"}`;
    expect(checkDist(dist(files)).problems.join('\n')).toMatch(
      /initial CSS is .* over the 8\.00 kB/,
    );
  });

  it('fails when a layer appears before tokens.css declares the order', () => {
    const files = baseFiles();
    files['assets/index-a.css'] = `@layer primitives{.a{color:red}}${GOOD_CSS}`;
    expect(checkDist(dist(files)).problems.join('\n')).toMatch(/cascade layers appear as/);
  });

  it('fails on source maps and on sourceMappingURL comments', () => {
    const files = baseFiles();
    files['assets/index-a.js.map'] = '{}';
    files['assets/vendor-b.js'] = 'export const x=1;\n//# sourceMappingURL=vendor-b.js.map';
    const problems = checkDist(dist(files)).problems.join('\n');
    expect(problems).toMatch(/source maps in the build/);
    expect(problems).toMatch(/sourceMappingURL comment/);
  });

  it('fails on inline script and inline style in the HTML (CSP)', () => {
    const html = HTML.replace('</head>', '<script>alert(1)</script></head>').replace(
      '<div id="root">',
      '<div id="root" style="color:red">',
    );
    const problems = checkDist(dist(baseFiles(), html)).problems.join('\n');
    expect(problems).toMatch(/inline <script>/);
    expect(problems).toMatch(/inline style attribute/);
  });

  it('reports a missing build instead of crashing', () => {
    expect(checkDist(join(tmpdir(), 'pve-no-such-dist')).problems[0]).toMatch(
      /run the build first/,
    );
  });
});

describe('helpers of the check', () => {
  it('reads the assets the HTML loads first', () => {
    expect(initialAssets(HTML)).toEqual({
      js: ['/assets/index-a.js', '/assets/vendor-b.js'],
      css: ['/assets/index-a.css'],
    });
  });

  it('keeps the order of first appearance of the layers', () => {
    expect(layerOrder('@layer a,b;@layer c{x{}}@layer a{y{}}')).toEqual(['a', 'b', 'c']);
  });

  it('finds static imports and ignores dynamic ones', () => {
    const code = 'import{a as b}from"./x.js";import"./y.js";const z=()=>import("./lazy.js");';
    expect(staticImports(code).sort()).toEqual(['./x.js', './y.js']);
  });
});
