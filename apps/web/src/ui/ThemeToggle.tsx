/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ThemeToggle.tsx
 * @description Light and dark theme switch; the choice is saved and applied as data-theme on the html element.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Moon, Sun } from 'lucide-react';
import { Icon } from './Icon';
import { useTheme } from './theme';
import styles from './ThemeToggle.module.css';

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      className={styles['toggle']}
      onClick={toggle}
      aria-label={dark ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
      title={dark ? 'Tema claro' : 'Tema escuro'}
      data-testid="theme-toggle"
      data-theme-current={theme}
    >
      <Icon icon={dark ? Sun : Moon} />
    </button>
  );
}
