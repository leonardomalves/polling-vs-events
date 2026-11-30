/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Button.tsx
 * @description Button primitive: primary, secondary and ghost variants, optional icon, busy state, aria-pressed for toggles.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ComponentPropsWithoutRef } from 'react';
import styles from './Button.module.css';
import { cx } from './cx';
import { Icon } from './Icon';
import type { IconComponent } from './types';

export interface ButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'type'> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'md' | 'sm';
  icon?: IconComponent;
  /** Toggle buttons expose their state through aria-pressed. */
  pressed?: boolean;
  type?: 'button' | 'submit';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  pressed,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={cx(styles['button'], className)}
      data-variant={variant}
      data-size={size}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
    >
      {icon === undefined ? null : <Icon icon={icon} />}
      {children}
    </button>
  );
}
