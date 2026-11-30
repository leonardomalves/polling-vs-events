/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        theme-init.js
 * @description Applies the saved theme to the html element before the first paint, as an external script because the CSP forbids inline scripts.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/* global document, localStorage */
(function applySavedTheme() {
  try {
    var saved = localStorage.getItem('pve-theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  } catch {
    // storage blocked: the system preference (prefers-color-scheme) applies
  }
})();
