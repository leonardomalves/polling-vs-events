/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        DemoLoadControl.tsx
 * @description Demo load control for the page headers: intensity, start and stop, time left with a 4 px bar and a short summary; always an explicit user action, disabled while the API is not healthy.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Info, Play, Square, TriangleAlert, Zap } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  INTENSITIES,
  MAX_DURATION_MS,
  MAX_IN_FLIGHT,
  MAX_TOTAL_WRITES,
  MAX_CUSTOM_RATE,
  MIN_CUSTOM_RATE,
  describeSummary,
  formatRate,
  formatRemaining,
  LIMIT_HINT,
  parseCustomRate,
  summaryLine,
} from '../../domain/demoLoad';
import { useApiStatus } from '../../lib/apiStatus';
import { useDemoLoadSession, useRegisterLoadControl, type LoadChoice } from '../../lib/session';
import { Button, Icon, SegmentedControl } from '../../ui';
import styles from './DemoLoadControl.module.css';

type Choice = LoadChoice;

const OPTIONS: readonly { id: Choice; label: string; testId: string }[] = [
  ...INTENSITIES.map((i) => ({
    id: i.id,
    label: `${i.label} ${i.perSecond}/s`,
    testId: `demo-load-rate-${i.id}`,
  })),
  { id: 'custom', label: 'Personalizado', testId: 'demo-load-rate-custom' },
];

const ptNumber = (n: number): string => new Intl.NumberFormat('pt-BR').format(n);

const RANGE_TEXT = `um inteiro de ${MIN_CUSTOM_RATE} a ${ptNumber(MAX_CUSTOM_RATE)}`;

const HELP = `A carga cria tickets reais no laboratório local (70% POST e 30% PATCH), por até ${MAX_DURATION_MS / 1000} s, e só começa quando você pede. O limite fica no cliente, porque a API não tem limite de taxa: o personalizado vai até ${ptNumber(MAX_CUSTOM_RATE)} escritas por segundo (Leve, Normal e Alta são 2, 5 e 15), mas o navegador não garante essa taxa: a efetiva é medida e mostrada ao lado da pedida, e o que ele não consegue enviar é descartado e contado. A carga é uma só, compartilhada por todas as páginas: ela continua se você trocar de página ou de aba, e o indicador no topo permite pará-la. Uma execução por vez, ${MAX_IN_FLIGHT} requisições em voo e no máximo ${ptNumber(MAX_TOTAL_WRITES)} escritas por execução. Essas requisições não entram nos contadores dos painéis. Para taxas altas use o k6-compare; a medição oficial é o make bench.`;

export function DemoLoadControl() {
  const api = useApiStatus();
  // the run belongs to the session, not to this page: it keeps going when the route changes
  const load = useDemoLoadSession();
  useRegisterLoadControl();
  // the choice lives in the session: coming back mid-run (or after a route change) shows the intensity
  // of the run, and outside a run the last choice of the user
  const { prefs, setPrefs } = load;
  const { choice, lastRate } = prefs;
  const [customText, setCustomText] = useState(prefs.customText);
  const uid = useId();
  const rangeId = `${uid}-range`;
  const errorId = `${uid}-error`;
  // polite announcements only at the start, the end and on error, never per write; what the session said
  // before this control mounted (a run in the background) is not repeated here
  const { announcement } = load;
  const seenSeq = useRef(announcement.seq);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    if (announcement.seq !== seenSeq.current) setAnnounce(announcement.text);
  }, [announcement]);

  const healthy = api.level === 'ok';
  const customRate = parseCustomRate(customText);
  const invalid = choice === 'custom' && customRate === null;
  const rate =
    choice === 'custom'
      ? customRate
      : (INTENSITIES.find((i) => i.id === choice)?.perSecond ?? null);
  const disabled = !load.running && (!healthy || rate === null);
  const unavailable = !load.running && !healthy;
  const summaryText = load.summary === null ? '' : describeSummary(load.summary);
  const summaryShort = load.summary === null ? '' : summaryLine(load.summary);
  const showSummary = load.summaryVisible && load.summary !== null;
  const { running } = load;

  return (
    <div
      className={styles['control']}
      data-testid="demo-load"
      data-running={running ? 'true' : 'false'}
    >
      <span className={styles['title']}>
        <Icon icon={Zap} size={14} />
        <span className={styles['titleText']}>Gerar carga</span>
      </span>
      <SegmentedControl
        label="Intensidade da carga"
        options={OPTIONS}
        value={choice}
        onChange={(id) => {
          if (running) return;
          if (id === 'custom') {
            setCustomText(String(lastRate));
            setPrefs({ choice: id, customText: String(lastRate) });
          } else {
            setPrefs({
              choice: id,
              lastRate: INTENSITIES.find((i) => i.id === id)?.perSecond ?? lastRate,
            });
          }
        }}
      />
      {choice === 'custom' ? (
        <label className={styles['field']}>
          <span className={styles['fieldLabel']}>escritas/s</span>
          <input
            type="number"
            className={styles['input']}
            min={MIN_CUSTOM_RATE}
            max={MAX_CUSTOM_RATE}
            step={1}
            inputMode="numeric"
            value={customText}
            disabled={running}
            aria-invalid={invalid ? 'true' : undefined}
            aria-describedby={invalid ? `${rangeId} ${errorId}` : rangeId}
            onChange={(e) => {
              setCustomText(e.target.value);
              const parsed = parseCustomRate(e.target.value);
              if (parsed !== null) setPrefs({ lastRate: parsed, customText: e.target.value });
            }}
            data-testid="demo-load-custom"
          />
        </label>
      ) : null}
      {choice === 'custom' ? (
        <span id={rangeId} className="sr-only">
          {RANGE_TEXT}
        </span>
      ) : null}
      {running ? (
        <Button icon={Square} onClick={load.stop} data-testid="demo-load-stop">
          Parar
        </Button>
      ) : (
        <Button
          variant="primary"
          icon={Play}
          disabled={disabled}
          onClick={() => {
            if (rate === null) return; // also validated here, not only while typing
            load.start(rate);
          }}
          data-testid="demo-load-start"
        >
          Iniciar
        </Button>
      )}
      <div className={styles['slot']}>
        {running ? (
          <div className={styles['progress']} data-testid="demo-load-progress">
            <span className={styles['time']} data-testid="demo-load-time">
              {formatRemaining(load.remainingMs)}
            </span>
            <svg
              className={styles['bar']}
              width="72"
              height="4"
              aria-hidden="true"
              focusable="false"
            >
              <rect className={styles['track']} x="0" y="0" width="72" height="4" rx="2" />
              <rect
                className={styles['fill']}
                x="0"
                y="0"
                width={Math.max(2, Math.round(72 * load.progress))}
                height="4"
                rx="2"
              />
            </svg>
            <span className={styles['rates']} data-testid="demo-load-rates">
              pedido <b data-testid="demo-load-requested">{formatRate(load.requested)}/s</b> ·
              efetivo{' '}
              <b data-testid="demo-load-effective">
                {load.effective === null ? '…' : `${formatRate(load.effective)}/s`}
              </b>
              {load.limitHit ? (
                <span className={styles['limit']} title={LIMIT_HINT} data-testid="demo-load-hint">
                  <Icon icon={TriangleAlert} size={12} /> no limite
                  <span className="sr-only"> {LIMIT_HINT}</span>
                </span>
              ) : null}
            </span>
          </div>
        ) : invalid ? (
          <p id={errorId} className={styles['error']} data-testid="demo-load-error">
            Use {RANGE_TEXT}
          </p>
        ) : unavailable ? (
          <p className={styles['note']} title={`Indisponível: ${api.label}`}>
            Indisponível: {api.label}
          </p>
        ) : showSummary ? (
          <p className={styles['note']} data-testid="demo-load-summary" title={summaryText}>
            {summaryShort}
          </p>
        ) : null}
      </div>
      <span className={styles['help']}>
        <button
          type="button"
          className={styles['info']}
          aria-label="Mais informações sobre a carga de demonstração"
          aria-describedby="demo-load-help"
        >
          <Info size={14} strokeWidth={1.75} aria-hidden="true" focusable="false" />
        </button>
        <span
          id="demo-load-help"
          role="tooltip"
          className={styles['tooltip']}
          data-testid="demo-load-help"
        >
          {HELP}
        </span>
      </span>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
