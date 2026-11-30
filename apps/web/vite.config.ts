/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        vite.config.ts
 * @description Vite build (React, no source maps, no inlined assets for the CSP) and Vitest setup (jsdom, 70% coverage gate on the domain and the view-models).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // fonts.css points at the woff2 files of the @fontsource packages (latin subset only)
    alias: { '@fontsource': fileURLToPath(new URL('./node_modules/@fontsource', import.meta.url)) },
  },
  server: { port: 5173, host: '127.0.0.1' },
  build: {
    outDir: 'dist',
    // no .map files: the image never ships them (see the Dockerfile) and the bundle budget stays honest
    sourcemap: false,
    // CSP: styles come from a file ('self'); nothing is inlined into the HTML
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    // CSS Modules keep their written class names in tests, so assertions never depend on hashes
    css: { include: [/\.module\.css$/], modules: { classNameStrategy: 'non-scoped' } },
    coverage: {
      provider: 'v8',
      include: ['src/domain/**', 'src/features/**/*View.ts'],
      exclude: ['src/**/*.test.{ts,tsx}'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
