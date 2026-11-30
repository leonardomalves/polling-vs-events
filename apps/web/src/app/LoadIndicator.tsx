/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        LoadIndicator.tsx
 * @description Header indicator of the shared demo load, on every route: pedido, efetivo, time left and a stop button while it runs, then a short outcome; it holds the polite live region only when no page control does.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Square, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatRate, formatRemaining, formatSent, outcomeLead } from '../domain/demoLoad';
import { useDemoLoadSession } from '../lib/session';
import { ActivityIndicator, type ActivityDetail } from '../ui';

export function LoadIndicator() {
  const load = useDemoLoadSession();
  const { running, summary, endedVisible, announcement, controlCount } = load;

  // On pages with the control, the control owns the announcements. Without one, this region does, and it
  // says only what happens after it is there (start, end, error), never what was already going on.
  const [spoken, setSpoken] = useState('');
  const hasControl = controlCount > 0;
  const { seq, text } = announcement;
  const seen = useRef(seq);
  useEffect(() => {
    // only a NEW announcement is spoken here; a change of owner alone never repeats an old one
    const isNew = seq !== seen.current;
    seen.current = seq;
    if (hasControl) setSpoken('');
    else if (isNew) setSpoken(text);
  }, [seq, text, hasControl]);

  let indicator = null;
  if (running) {
    const details: ActivityDetail[] = [
      { text: `pedido ${formatRate(load.requested)}/s` },
      { text: `efetivo ${load.effective === null ? '…' : `${formatRate(load.effective)}/s`}` },
      { text: `${formatRemaining(load.remainingMs)} restantes`, essential: true },
    ];
    indicator = (
      <ActivityIndicator
        icon={Zap}
        label="Carga em andamento"
        details={details}
        state="busy"
        action={{ label: 'Parar', icon: Square, onClick: load.stop, testId: 'load-indicator-stop' }}
        testId="load-indicator"
        data-running="true"
      />
    );
  } else if (summary !== null && endedVisible) {
    indicator = (
      <ActivityIndicator
        icon={Zap}
        label={outcomeLead(summary)}
        details={[{ text: formatSent(summary), essential: true }]}
        state="done"
        testId="load-indicator"
        data-running="false"
      />
    );
  }

  return (
    <>
      {indicator}
      <p className="sr-only" role="status" aria-live="polite" data-testid="load-indicator-live">
        {spoken}
      </p>
    </>
  );
}
