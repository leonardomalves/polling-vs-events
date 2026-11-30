/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        main.tsx
 * @description Entry point: loads the style layers in order (tokens first), applies the saved theme and mounts the router.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
// The three style sheets come first on purpose: tokens.css declares the order of the cascade layers,
// and the first @layer seen by the browser wins. The build check (check-bundle-size.mjs) verifies it.
import './ui/tokens.css';
import './ui/fonts.css';
import './ui/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './app/router';
import { syncStoredTheme } from './ui/theme';

// public/theme-init.js already did this before the first paint; this covers a blocked or missing script
syncStoredTheme();

const container = document.getElementById('root');
if (container === null) throw new Error('Missing #root element');

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
