/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        tabs.test.tsx
 * @description UT-083: tabs follow the ARIA pattern (roles, wiring, roving tabindex, arrows, Home and End, hidden panels).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Tabs } from './Tabs';

const ITEMS = [
  { id: 'a', label: 'Primeira', panel: <button type="button">dentro A</button>, testId: 'tab-a' },
  { id: 'b', label: 'Segunda', panel: <p>conteúdo B</p>, testId: 'tab-b' },
  { id: 'c', label: 'Terceira', panel: <p>conteúdo C</p>, testId: 'tab-c' },
] as const;

function setup(extra: { value?: string; onChange?: (id: string) => void } = {}) {
  return render(
    <Tabs
      label="Seções"
      items={ITEMS}
      {...(extra.value === undefined ? {} : { value: extra.value })}
      {...(extra.onChange === undefined ? {} : { onChange: extra.onChange })}
    />,
  );
}

describe('Tabs (UT-083)', () => {
  it('exposes tablist, tab and tabpanel with their relations', () => {
    setup();
    expect(screen.getByRole('tablist', { name: 'Seções' })).toBeTruthy();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    const panel = screen.getByRole('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0]?.id);
    expect(tabs[0]?.getAttribute('aria-controls')).toBe(panel.id);
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
  });

  it('keeps one tab in the tab order (roving tabindex)', () => {
    setup();
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('tabindex'))).toEqual([
      '0',
      '-1',
      '-1',
    ]);
  });

  it('hides the other panels, so they cannot be focused or read', () => {
    const { container } = setup();
    const panels = container.querySelectorAll('[role="tabpanel"]');
    expect(panels).toHaveLength(3);
    expect([...panels].map((p) => p.hasAttribute('hidden'))).toEqual([false, true, true]);
    expect(screen.queryByText('conteúdo B')).toBeNull();
    expect(screen.getByText('dentro A')).toBeTruthy();
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1); // hidden panels leave the accessibility tree
  });

  it('moves and selects with the arrow keys, wrapping around', () => {
    setup();
    const [a, b, c] = screen.getAllByRole('tab') as [HTMLElement, HTMLElement, HTMLElement];
    a.focus();
    fireEvent.keyDown(a, { key: 'ArrowRight' });
    expect(b.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(b);
    fireEvent.keyDown(b, { key: 'ArrowRight' });
    fireEvent.keyDown(c, { key: 'ArrowRight' });
    expect(a.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(a, { key: 'ArrowLeft' });
    expect(c.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(c);
  });

  it('jumps to the first and last tab with Home and End', () => {
    setup();
    const [a, , c] = screen.getAllByRole('tab') as [HTMLElement, HTMLElement, HTMLElement];
    fireEvent.keyDown(a, { key: 'End' });
    expect(c.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(c, { key: 'Home' });
    expect(a.getAttribute('aria-selected')).toBe('true');
  });

  it('ignores other keys', () => {
    setup();
    const [a] = screen.getAllByRole('tab') as [HTMLElement];
    fireEvent.keyDown(a, { key: 'x' });
    expect(a.getAttribute('aria-selected')).toBe('true');
  });

  it('selects on click and reports the change', () => {
    const onChange = vi.fn();
    setup({ onChange });
    fireEvent.click(screen.getByTestId('tab-b'));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.getByText('conteúdo B')).toBeTruthy();
    expect(screen.getByTestId('tab-b').getAttribute('tabindex')).toBe('0');
  });

  it('can be controlled by the parent', () => {
    const onChange = vi.fn();
    const { rerender } = setup({ value: 'c', onChange });
    expect(screen.getByTestId('tab-c').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByTestId('tab-a'));
    expect(onChange).toHaveBeenCalledWith('a');
    // the parent has not accepted the change yet: the selection does not move
    expect(screen.getByTestId('tab-c').getAttribute('aria-selected')).toBe('true');
    rerender(<Tabs label="Seções" items={ITEMS} value="a" onChange={onChange} />);
    expect(screen.getByTestId('tab-a').getAttribute('aria-selected')).toBe('true');
  });
});
