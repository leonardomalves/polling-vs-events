/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        RequestCounter.tsx
 * @description Visible count of the HTTP requests this panel has issued since the page opened, with a breakdown by kind.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useRequestCounts, type RequestCounter as Counter } from '../lib/requestCounter';

export interface RequestCounterProps {
  counter: Counter;
}

export function RequestCounter({ counter }: RequestCounterProps) {
  const counts = useRequestCounts(counter);
  return (
    <section
      className="counter"
      aria-labelledby="request-counter-title"
      data-testid="request-counter"
    >
      <h2 id="request-counter-title" className="counter-title">
        Requisições HTTP deste painel
      </h2>
      <p className="counter-total">
        <output data-testid="request-count" aria-live="off">
          {counts.total}
        </output>
      </p>
      <dl className="counter-breakdown">
        <div>
          <dt>snapshot</dt>
          <dd data-testid="request-count-snapshot">{counts.snapshot}</dd>
        </div>
        <div>
          <dt>polling (since)</dt>
          <dd data-testid="request-count-poll">{counts.poll}</dd>
        </div>
        <div>
          <dt>resync</dt>
          <dd data-testid="request-count-resync">{counts.resync}</dd>
        </div>
        <div>
          <dt>stream (SSE)</dt>
          <dd data-testid="request-count-stream">{counts.stream}</dd>
        </div>
        <div>
          <dt>escritas (POST)</dt>
          <dd data-testid="request-count-write">{counts.write}</dd>
        </div>
      </dl>
      {counts.metrics > 0 ? (
        <p className="counter-aside" data-testid="request-count-metrics">
          Coletas de /metrics: {counts.metrics} (fora da comparação)
        </p>
      ) : null}
    </section>
  );
}
