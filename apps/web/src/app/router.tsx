/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        router.tsx
 * @description Route table: / and unknown paths redirect to /comparacao (the home page); each page is loaded on demand with React.lazy.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { lazy } from 'react';
import { Navigate, createBrowserRouter } from 'react-router-dom';
import { Layout } from './Layout';

const ComparePage = lazy(() =>
  import('../features/compare/ComparePage').then((m) => ({ default: m.ComparePage })),
);
const TelemetryPage = lazy(() =>
  import('../features/telemetry/TelemetryPage').then((m) => ({ default: m.TelemetryPage })),
);
const TicketsPage = lazy(() =>
  import('../features/tickets/TicketsPage').then((m) => ({ default: m.TicketsPage })),
);

export const routes = [
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/comparacao" replace /> },
      { path: 'comparacao', element: <ComparePage /> },
      { path: 'telemetry', element: <TelemetryPage /> },
      // the key remounts the page when the mode changes, so the cursor and the counter never leak between modes
      { path: 'polling', element: <TicketsPage key="polling" mode="polling" /> },
      { path: 'events', element: <TicketsPage key="events" mode="events" /> },
      { path: '*', element: <Navigate to="/comparacao" replace /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
