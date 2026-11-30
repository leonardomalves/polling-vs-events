/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        BenchmarkCard.tsx
 * @description Reference card of the official benchmark (results/example-report.json): fixed numbers with date, parameters and hardware, never mixed with the live values of the panels.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { ExternalLink } from 'lucide-react';
import { Icon } from '../../ui';
import styles from './BenchmarkCard.module.css';
import { buildReferenceView } from './compareView';

const VIEW = buildReferenceView();

export function BenchmarkCard() {
  const view = VIEW;
  return (
    <section
      className={styles['card']}
      aria-labelledby="benchmark-title"
      data-testid="benchmark-reference"
    >
      <header className={styles['head']}>
        <div className={styles['heading']}>
          <h2 id="benchmark-title" className={styles['title']}>
            Referência do benchmark
          </h2>
          <p className={styles['fixed']}>valores fixos do relatório, não são ao vivo</p>
        </div>
        <p className={styles['reduction']} data-testid="benchmark-reduction">
          <span className={styles['reductionValue']}>−{view.reduction}</span>
          <span className={styles['reductionLabel']}>queries/s no banco</span>
        </p>
      </header>

      <div className={styles['body']}>
        <table className={styles['table']} data-testid="benchmark-table">
          <caption className="sr-only">
            Mediana das repetições válidas do benchmark, por modo de entrega
          </caption>
          <thead>
            <tr>
              <th scope="col" className={styles['th']}>
                Métrica
              </th>
              <th scope="col" className={styles['th']} data-align="end" data-entity="polling">
                Polling
              </th>
              <th scope="col" className={styles['th']} data-align="end" data-entity="events">
                Eventos
              </th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((row) => (
              <tr key={row.id} data-testid={`benchmark-row-${row.id}`}>
                <th scope="row" className={styles['rowHead']} title={row.hint}>
                  {row.label}
                </th>
                <td className={styles['num']} data-testid={`benchmark-${row.id}-polling`}>
                  {row.polling}
                </td>
                <td className={styles['num']} data-testid={`benchmark-${row.id}-events`}>
                  {row.events}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className={styles['meta']}>
          <div>
            <dt>Medido em</dt>
            <dd data-testid="benchmark-date">
              {view.date} · commit <code>{view.commit}</code>
            </dd>
          </div>
          <div>
            <dt>Parâmetros</dt>
            <dd data-testid="benchmark-params" title={view.params}>
              {view.params}
            </dd>
          </div>
          <div>
            <dt>Hardware</dt>
            <dd data-testid="benchmark-hardware" title={view.hardware}>
              {view.hardware}
            </dd>
          </div>
          <div>
            <dt>Veredito</dt>
            <dd>{view.verdict}</dd>
          </div>
          <div>
            <dt>Relatório</dt>
            <dd>
              <a
                href={view.reportHref}
                className={styles['link']}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="benchmark-report-link"
              >
                <code>{view.reportPath}</code>
                <Icon icon={ExternalLink} size={12} />
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </dd>
          </div>
        </dl>
      </div>

      <p className={styles['note']}>
        Esta tela mantém polling e SSE ligados ao mesmo tempo e dobra a carga na API; para medir um
        modo isolado, use /polling ou /events.
      </p>
    </section>
  );
}
