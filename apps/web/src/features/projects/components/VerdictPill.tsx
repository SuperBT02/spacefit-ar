import { Check, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ProjectVerdict } from '../verdict';

interface VerdictPillProps {
  verdict: ProjectVerdict;
  /** Ajoute la marge la plus faible : « Ça passe · 4 cm de marge ». */
  withMargin?: boolean;
  className?: string;
}

/** Verdict à trois états (EF-11) : ça passe, à vérifier au mètre, ça ne passe pas. */
export function VerdictPill({ verdict, withMargin = false, className }: VerdictPillProps) {
  const Icon = verdict.status === 'ok' ? Check : verdict.status === 'tight' ? TriangleAlert : X;
  return (
    <span
      className={cn(
        'inline-flex min-h-7 items-center gap-1.5 rounded-full bg-white/88 px-2.5 py-1 text-xs font-semibold',
        verdict.status === 'ok' ? 'text-[var(--sf-ink)]' : 'text-[var(--sf-signal)]',
        className,
      )}
    >
      <Icon size={13} strokeWidth={2.2} aria-hidden className="shrink-0" />
      {withMargin && verdict.margin ? `${verdict.label} · ${verdict.margin}` : verdict.label}
    </span>
  );
}
