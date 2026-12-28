import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface PanelProps {
  title: string;
  /** Action à droite du titre. */
  action?: ReactNode;
  children: ReactNode;
  delay?: number;
  className?: string;
}

/** Panneau en verre d'une page de projet : un titre, une action éventuelle, un contenu. */
export function Panel({ title, action, children, delay = 0.3, className }: PanelProps) {
  return (
    <section className={cn('sf-glass sf-rise flex flex-col gap-4 rounded-[2rem] p-5 lg:p-5.5', className)} style={{ animationDelay: `${delay}s` }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-[-0.035em]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
