import type { ReactNode } from 'react';

interface PrimaryActionProps {
  children: ReactNode;
  busy?: boolean;
  disabled?: boolean;
}

/** Bouton principal d'un écran de compte : pilule en verre fumé, reflet qui passe une fois. */
export function PrimaryAction({ children, busy = false, disabled = false }: PrimaryActionProps) {
  return (
    <button
      type="submit"
      disabled={disabled || busy}
      aria-busy={busy}
      className="acct-glass-dark acct-rise relative flex min-h-15 w-full items-center justify-center overflow-hidden rounded-full text-base font-medium transition-opacity disabled:opacity-60"
      style={{ animationDelay: '0.5s' }}
    >
      <span aria-hidden className="acct-sheen" />
      {children}
    </button>
  );
}
