/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        check-bundle-size.d.mts
 * @description Type declarations of the bundle check, so its functions can be unit tested.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export const BUDGET: { readonly jsBytes: number; readonly cssBytes: number };
export const LAYERS: readonly string[];
export function layerOrder(css: string): string[];
export function initialAssets(html: string): { js: string[]; css: string[] };
export function gzipSize(buffer: Uint8Array): number;
export function staticImports(source: string): string[];
export interface BundleCheckResult {
  problems: string[];
  jsBytes?: number;
  cssBytes?: number;
  lazyJs?: number;
  lazyCss?: number;
  fonts?: number;
}
export function checkDist(dist: string): BundleCheckResult;
