/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Layout.tsx
 * @description App shell: skip link, navigation between telemetry and the two modes and the routed page.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { NavLink, Outlet } from 'react-router-dom';

export function Layout() {
  return (
    <>
      <a className="skip-link" href="#main">
        Ir para o conteúdo
      </a>
      <header className="site-head">
        <span className="site-title">polling-vs-events</span>
        <nav aria-label="Modos do painel">
          <NavLink to="/telemetry" data-testid="nav-telemetry">
            Telemetria
          </NavLink>
          <NavLink to="/polling" data-testid="nav-polling">
            Polling
          </NavLink>
          <NavLink to="/events" data-testid="nav-events">
            Eventos
          </NavLink>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
