/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ui.test.tsx
 * @description Primitives and patterns of the UI layer: button, segmented control, chip, badge, icons, theme, page header, grid, shell, chart card.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Plus } from 'lucide-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import themeInit from '../../public/theme-init.js?raw';
import { Badge } from './Badge';
import { Button } from './Button';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { SegmentedControl } from './SegmentedControl';
import { StatusIcon } from './StatusIcon';
import { ThemeToggle } from './ThemeToggle';
import { useElementSize } from './hooks/useElementSize';
import { AppShell } from './patterns/AppShell';
import { ChartCard } from './patterns/ChartCard';
import { FoldCell, FoldGrid } from './patterns/FoldGrid';
import { MetricList, MetricRow } from './patterns/MetricRow';
import { PageHeader } from './patterns/PageHeader';
import { THEME_STORAGE_KEY, currentTheme, isTheme, setTheme, syncStoredTheme } from './theme';
import { cx } from './cx';

describe('primitives', () => {
  it('cx joins only real class names', () => {
    expect(cx('a', false, undefined, null, '', 'b')).toBe('a b');
  });

  it('Button defaults to type=button, supports an icon, busy-style disabling and aria-pressed', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button icon={Plus} onClick={onClick} data-testid="b">
        Criar
      </Button>,
    );
    const button = screen.getByTestId('b');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    rerender(
      <Button pressed disabled data-testid="b">
        Criar
      </Button>,
    );
    expect(screen.getByTestId('b').getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByTestId('b') as HTMLButtonElement).disabled).toBe(true);
  });

  it('SegmentedControl marks the selected option and reports a pick', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        label="Janela"
        options={[
          { id: 'a', label: 'A', testId: 'seg-a' },
          { id: 'b', label: 'B', testId: 'seg-b' },
        ]}
        value="a"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('group', { name: 'Janela' })).toBeTruthy();
    expect(screen.getByTestId('seg-a').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('seg-b').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('seg-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('Chip shows the state as icon and text, Badge as a neutral or entity tag', () => {
    render(
      <>
        <Chip level="critical" data-testid="chip">
          Crítico
        </Chip>
        <Badge entity="polling" data-testid="badge">
          Polling
        </Badge>
        <Badge mono data-testid="plain">
          x
        </Badge>
      </>,
    );
    expect(screen.getByTestId('chip').querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('chip').textContent).toBe('Crítico');
    expect(screen.getByTestId('badge').getAttribute('data-entity')).toBe('polling');
    expect(screen.getByTestId('plain').getAttribute('data-mono')).toBe('true');
    expect(screen.getByTestId('plain').hasAttribute('data-entity')).toBe(false);
  });

  it('StatusIcon is decorative and has one shape per level', () => {
    const shapes = (['ok', 'attention', 'critical', 'unknown'] as const).map((level) => {
      const { container, unmount } = render(<StatusIcon level={level} />);
      const svg = container.querySelector('svg');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      const signature = [...(svg?.children ?? [])]
        .map((c) => c.getAttribute('d') ?? c.tagName)
        .join('|');
      unmount();
      return signature;
    });
    expect(new Set(shapes).size).toBe(4);
  });

  it('Icon is decorative unless it has a label', () => {
    const { container, rerender } = render(<Icon icon={Plus} />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    rerender(<Icon icon={Plus} label="Adicionar" />);
    expect(screen.getByRole('img', { name: 'Adicionar' })).toBeTruthy();
  });
});

describe('theme (US-007 light and dark)', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
  });

  it('follows the system preference until the user chooses', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('dark'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    expect(currentTheme()).toBe('dark');
    setTheme('light');
    expect(currentTheme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('falls back to light without matchMedia and validates stored values', () => {
    expect(currentTheme()).toBe('light');
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('sepia')).toBe(false);
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    syncStoredTheme();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    syncStoredTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('ThemeToggle flips the theme, saves it and names the action', () => {
    render(<ThemeToggle />);
    const toggle = screen.getByTestId('theme-toggle');
    expect(toggle.getAttribute('aria-label')).toBe('Mudar para o tema escuro');
    fireEvent.click(toggle);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(screen.getByTestId('theme-toggle').getAttribute('aria-label')).toBe(
      'Mudar para o tema claro',
    );
    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('survives blocked storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => setTheme('dark')).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(() => syncStoredTheme()).not.toThrow();
  });

  it('the pre-paint script uses the same key and is not inline', () => {
    expect(themeInit).toContain(`'${THEME_STORAGE_KEY}'`);
    expect(themeInit).toContain("setAttribute('data-theme'");
  });
});

describe('patterns', () => {
  it('PageHeader is a single header with title, optional parts and actions', () => {
    const { rerender } = render(<PageHeader title="Telemetria" testId="ph" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Telemetria' })).toBeTruthy();
    expect(screen.queryByText('Observabilidade')).toBeNull();
    rerender(
      <PageHeader
        title="Telemetria"
        eyebrow="Observabilidade"
        description="Texto curto"
        actions={<button type="button">Ação</button>}
        testId="ph"
      />,
    );
    const header = screen.getByTestId('ph');
    expect(within(header).getByText('Observabilidade')).toBeTruthy();
    expect(within(header).getByText('Texto curto').getAttribute('title')).toBe('Texto curto');
    expect(within(header).getByRole('button', { name: 'Ação' })).toBeTruthy();
  });

  it('FoldGrid exposes its layout and cells declare span and scroll', () => {
    render(
      <FoldGrid columns={2} rows="head-fill" testId="fold">
        <FoldCell span={2}>topo</FoldCell>
        <FoldCell scroll>tabela</FoldCell>
      </FoldGrid>,
    );
    const grid = screen.getByTestId('fold');
    expect(grid.getAttribute('data-columns')).toBe('2');
    expect(grid.getAttribute('data-rows')).toBe('head-fill');
    expect(screen.getByText('topo').getAttribute('data-span')).toBe('2');
    expect(screen.getByText('tabela').getAttribute('data-scroll')).toBe('true');
    expect(grid.hasAttribute('style')).toBe(false);
  });

  it('MetricRow lists label and value pairs', () => {
    render(
      <MetricList label="Detalhes">
        <MetricRow label="snapshot" value={3} testId="m" />
      </MetricList>,
    );
    expect(screen.getByTestId('m').textContent).toBe('3');
    expect(screen.getByText('snapshot').tagName).toBe('DT');
  });

  it('AppShell has a skip link, the main landmark and the signature', () => {
    render(
      <AppShell
        brand="marca"
        nav={<nav aria-label="Principal" />}
        tools="ferramentas"
        signature="um sistema KREV"
      >
        <p>conteúdo</p>
      </AppShell>,
    );
    expect(screen.getByRole('link', { name: 'Ir para o conteúdo' }).getAttribute('href')).toBe(
      '#main',
    );
    const main = screen.getByRole('main');
    expect(main.id).toBe('main');
    expect(main.getAttribute('tabindex')).toBe('-1');
    expect(screen.getByTestId('signature').textContent).toBe('um sistema KREV');
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
  });

  it('ChartCard toggles series from the legend and falls back to a table', () => {
    render(
      <ChartCard
        id="c"
        title="Gráfico"
        description="desc"
        legend={[
          { id: 'a', label: 'A', slot: 1 },
          { id: 'b', label: 'B', slot: 2 },
        ]}
        table={{ caption: 'Legenda', firstColumn: 'Hora', columns: ['A'], rows: [] }}
      >
        {({ hidden }) => <p data-testid="plot">{[...hidden].join(',')}</p>}
      </ChartCard>,
    );
    fireEvent.click(screen.getByTestId('chart-c-legend-a'));
    expect(screen.getByTestId('plot').textContent).toBe('a');
    expect(screen.getByTestId('chart-c-legend-a').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('chart-c-table-toggle'));
    expect(screen.queryByTestId('plot')).toBeNull();
    expect(screen.getByText('Sem dados no período.')).toBeTruthy();
  });
});

describe('useElementSize', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the fallback where ResizeObserver is missing', () => {
    function Probe() {
      const [ref, size] = useElementSize<HTMLDivElement>({ width: 300, height: 120 });
      return (
        <div ref={ref} data-testid="probe">
          {size.width}x{size.height}
        </div>
      );
    }
    render(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('300x120');
  });

  it('follows the observed size and ignores empty boxes', () => {
    let notify: ((entries: unknown[]) => void) | undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: (entries: unknown[]) => void) {
          notify = cb;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    function Probe() {
      const [ref, size] = useElementSize<HTMLDivElement>({ width: 10, height: 10 });
      return (
        <div ref={ref} data-testid="probe">
          {size.width}x{size.height}
        </div>
      );
    }
    render(<Probe />);
    act(() => notify?.([{ contentRect: { width: 480.7, height: 200.2 } }]));
    expect(screen.getByTestId('probe').textContent).toBe('480x200');
    act(() => notify?.([{ contentRect: { width: 0, height: 0 } }]));
    expect(screen.getByTestId('probe').textContent).toBe('480x200');
  });
});
