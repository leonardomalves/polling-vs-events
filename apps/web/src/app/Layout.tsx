/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Layout.tsx
 * @description App shell wiring: session state (telemetry and demo load) above the routed page, brand, navigation between the comparison, the two modes and telemetry, API state, theme switch and the lazily loaded routed page.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Activity } from 'lucide-react';
import { Suspense } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { ApiStatusProvider, useApiStatus } from '../lib/apiStatus';
import { AppShell, Icon, StatusIcon, ThemeToggle } from '../ui';
import { LoadIndicator } from './LoadIndicator';
import styles from './Layout.module.css';
import { SessionProvider, type SessionOptions } from './SessionProvider';

const LINKS = [
  { to: '/comparacao', label: 'Comparação', testId: 'nav-comparacao' },
  { to: '/polling', label: 'Polling', testId: 'nav-polling' },
  { to: '/events', label: 'Eventos', testId: 'nav-events' },
  { to: '/telemetry', label: 'Telemetria', testId: 'nav-telemetry' },
] as const;

function ApiIndicator() {
  const status = useApiStatus();
  return (
    <p className={styles['api']} data-testid="api-status" data-level={status.level} role="status">
      <StatusIcon level={status.level} size={14} />
      <span>{status.label}</span>
    </p>
  );
}

export interface LayoutProps {
  /** Test seams of the session (fetch, intervals); the router passes nothing. */
  session?: SessionOptions;
}

export function Layout({ session }: LayoutProps = {}) {
  return (
    <ApiStatusProvider>
      <SessionProvider {...(session === undefined ? {} : { options: session })}>
        <AppShell
          brand={
            <>
              <span className={styles['mark']} aria-hidden="true">
                <Icon icon={Activity} size={14} />
              </span>
              <span>polling-vs-events</span>
            </>
          }
          nav={
            <nav className={styles['nav']} aria-label="Modos do painel">
              {LINKS.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  className={styles['link'] ?? ''}
                  data-testid={link.testId}
                >
                  {link.label}
                </NavLink>
              ))}
            </nav>
          }
          tools={
            <>
              <LoadIndicator />
              <ApiIndicator />
              <ThemeToggle />
            </>
          }
          footerNote="Polling × eventos, medido de ponta a ponta"
          signature="um sistema KREV"
        >
          <Suspense fallback={<p className={styles['loading']}>Carregando...</p>}>
            <Outlet />
          </Suspense>
        </AppShell>
      </SessionProvider>
    </ApiStatusProvider>
  );
}
