import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Obligatoire : un bouton icône n'a pas de texte visible. */
  label: string;
  active?: boolean;
  children: ReactNode;
}

/** Bouton icône rond (cible tactile 44 px), avec état actif pour les bascules. */
export function IconButton({ label, active, className, children, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      {...(active !== undefined && { 'aria-pressed': active })}
      className={cn(
        'grid size-11 place-items-center rounded-full border transition-colors duration-150',
        active
          ? 'border-brand bg-brand text-white'
          : 'border-line bg-surface/90 text-ink-soft backdrop-blur hover:border-line-strong hover:text-ink',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
