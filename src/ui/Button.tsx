import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost';
type Size = 'md' | 'lg';

const BASE =
  'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50 select-none';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-strong active:bg-brand-strong shadow-sm',
  secondary: 'bg-surface text-ink border border-line-strong hover:border-ink/40 hover:bg-sunken/60',
  ghost: 'text-ink-soft hover:bg-sunken hover:text-ink',
};

const SIZES: Record<Size, string> = {
  md: 'min-h-11 px-5 text-sm',
  lg: 'min-h-13 px-6 text-base',
};

interface StyleProps {
  variant?: Variant;
  size?: Size;
  block?: boolean;
}

const classes = ({ variant = 'primary', size = 'md', block = false }: StyleProps, extra?: string) =>
  cn(BASE, VARIANTS[variant], SIZES[size], block && 'w-full', extra);

type ButtonProps = StyleProps & ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode };

export function Button({ variant, size, block, className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={classes(
        {
          ...(variant !== undefined && { variant }),
          ...(size !== undefined && { size }),
          ...(block !== undefined && { block }),
        },
        className,
      )}
      {...props}
    />
  );
}

type ButtonLinkProps = StyleProps & LinkProps & { children: ReactNode };

/** Même apparence qu'un bouton, mais navigue (CTA vers l'AR, le Studio…). */
export function ButtonLink({ variant, size, block, className, ...props }: ButtonLinkProps) {
  return (
    <Link
      className={classes(
        {
          ...(variant !== undefined && { variant }),
          ...(size !== undefined && { size }),
          ...(block !== undefined && { block }),
        },
        className,
      )}
      {...props}
    />
  );
}
