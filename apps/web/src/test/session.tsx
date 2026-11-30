/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        session.tsx
 * @description Test harness: mounts a page inside the same session and API status providers the shell uses, with the fetch seams of the session.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import { SessionProvider, type SessionOptions } from '../app/SessionProvider';
import { ApiStatusProvider } from '../lib/apiStatus';

export function SessionHarness({
  children,
  options,
}: {
  children: ReactNode;
  options?: SessionOptions;
}) {
  return (
    <ApiStatusProvider>
      <SessionProvider {...(options === undefined ? {} : { options })}>{children}</SessionProvider>
    </ApiStatusProvider>
  );
}
