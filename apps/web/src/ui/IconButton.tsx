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
        'grid size-11.5 place-items-center rounded-2xl transition-colors duration-150',
        active
          ? 'sf-glass-dark'
          : 'sf-glass text-ink hover:bg-white/60',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
