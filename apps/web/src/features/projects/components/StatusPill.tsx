import type { ProjectStatus } from '@spacefit/contracts';
import { Check, Clock, Lock, PencilLine, Ruler, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';
import { STATUS_LABEL } from '../messages';

const LOOK: Record<ProjectStatus, { icon: LucideIcon; className: string }> = {
  draft: { icon: PencilLine, className: 'bg-white/88 text-[var(--sf-ink)]' },
  shared: { icon: Clock, className: 'bg-white/88 text-[var(--sf-ink)]' },
  changes_requested: { icon: TriangleAlert, className: 'bg-white/88 text-[var(--sf-signal)]' },
  approved: { icon: Check, className: 'sf-glass-dark' },
  survey_confirmed: { icon: Ruler, className: 'sf-glass-dark' },
  in_production: { icon: Lock, className: 'sf-glass-dark' },
};

interface StatusPillProps {
  status: ProjectStatus;
  className?: string;
}

/** État d'un projet, en une étiquette. */
export function StatusPill({ status, className }: StatusPillProps) {
  const { icon: Icon, className: look } = LOOK[status];
  return (
    <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap', look, className)}>
      <Icon size={13} strokeWidth={2.2} aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}
