/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        AppShell.tsx
 * @description App shell: skip link, 48 px header (brand, navigation, API state, theme), main region and the discreet footer signature.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import styles from './AppShell.module.css';

export interface AppShellProps {
  brand: ReactNode;
  /** Navigation (a nav landmark with its own accessible name). */
  nav: ReactNode;
  /** API state indicator and theme switch. */
  tools: ReactNode;
  /** Left text of the footer. */
  footerNote?: string;
  /** Signature on the right of the footer. */
  signature: string;
  children: ReactNode;
}

export function AppShell({ brand, nav, tools, footerNote, signature, children }: AppShellProps) {
  return (
    <div className={styles['shell']}>
      <a className={styles['skip']} href="#main">
        Ir para o conteúdo
      </a>
      <header className={styles['header']}>
        <div className={styles['brand']}>{brand}</div>
        <div className={styles['nav']}>{nav}</div>
        <div className={styles['tools']}>{tools}</div>
      </header>
      <main id="main" tabIndex={-1} className={styles['main']}>
        {children}
      </main>
      <footer className={styles['footer']}>
        <span>{footerNote}</span>
        <span data-testid="signature">{signature}</span>
      </footer>
    </div>
  );
}
