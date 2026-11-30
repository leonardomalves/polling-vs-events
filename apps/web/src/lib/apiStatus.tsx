/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        apiStatus.tsx
 * @description Context that carries the API state from the active page to the shell indicator, with no request of its own.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ApiLevel = 'ok' | 'attention' | 'critical' | 'unknown';

export interface ApiStatus {
  level: ApiLevel;
  label: string;
}

export const WAITING_STATUS: ApiStatus = { level: 'unknown', label: 'Aguardando a API' };

interface ApiStatusContextValue {
  status: ApiStatus;
  report(status: ApiStatus | null): void;
}

const ApiStatusContext = createContext<ApiStatusContextValue>({
  status: WAITING_STATUS,
  report: () => undefined,
});

export function ApiStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ApiStatus>(WAITING_STATUS);
  const report = useCallback((next: ApiStatus | null) => setStatus(next ?? WAITING_STATUS), []);
  const value = useMemo(() => ({ status, report }), [status, report]);
  return <ApiStatusContext.Provider value={value}>{children}</ApiStatusContext.Provider>;
}

export function useApiStatus(): ApiStatus {
  return useContext(ApiStatusContext).status;
}

/** Called by a page with the state of its own data source; cleared when the page unmounts. */
export function useReportApiStatus(level: ApiLevel, label: string): void {
  const { report } = useContext(ApiStatusContext);
  useEffect(() => {
    report({ level, label });
    return () => report(null);
  }, [report, level, label]);
}
