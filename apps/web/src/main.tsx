/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        main.tsx
 * @description Entry point and router: / redirects to /telemetry; /telemetry, /polling and /events are the pages.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, RouterProvider, createBrowserRouter } from 'react-router-dom';
import { EventsPage } from './routes/EventsPage';
import { Layout } from './routes/Layout';
import { PollingPage } from './routes/PollingPage';
import { TelemetryPage } from './routes/TelemetryPage';
import './styles.css';
import './telemetry.css';

const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/telemetry" replace /> },
      { path: 'telemetry', element: <TelemetryPage /> },
      { path: 'polling', element: <PollingPage /> },
      { path: 'events', element: <EventsPage /> },
      { path: '*', element: <Navigate to="/telemetry" replace /> },
    ],
  },
]);

const container = document.getElementById('root');
if (container === null) throw new Error('Missing #root element');

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
