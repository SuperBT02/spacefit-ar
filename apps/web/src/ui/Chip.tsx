import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface ChipProps {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** Pastille de filtre à bascule. */
export function Chip({ selected, onClick, children }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'min-h-11.5 shrink-0 rounded-2xl px-4 text-sm font-medium whitespace-nowrap transition-colors duration-150',
        selected
          ? 'sf-glass-dark'
          : 'sf-card text-ink hover:bg-white/70',
      )}
    >
      {children}
    </button>
  );
}
