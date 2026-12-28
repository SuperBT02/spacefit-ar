import type { ProjectStatus } from '@spacefit/contracts';
import { Check, Lock } from 'lucide-react';
import { cn } from '@/lib/cn';
import { PROJECT_TEXT as T, STEP_LABELS } from '../messages';

/** Nombre d'étapes franchies pour chaque état du projet. */
const DONE: Record<ProjectStatus, number> = {
  draft: 0,
  shared: 2,
  changes_requested: 2,
  approved: 3,
  survey_confirmed: 4,
  in_production: 5,
};

interface ProgressStepsProps {
  status: ProjectStatus;
  /** Précision sous chaque étape (date, « à faire »…), dans l'ordre des cinq étapes. */
  details: readonly string[];
}

/** Les cinq étapes d'un projet, du brouillon à la fabrication. La dernière reste verrouillée jusqu'au relevé. */
export function ProgressSteps({ status, details }: ProgressStepsProps) {
  const done = DONE[status];
  return (
    <ol aria-label={T.stepsLabel} className="sf-glass-strong sf-rise m-0 flex list-none flex-wrap gap-x-2.5 gap-y-3.5 rounded-[1.75rem] px-5 py-4" style={{ animationDelay: '0.15s' }}>
      {STEP_LABELS.map((label, index) => {
        const state = index < done ? 'done' : index === done ? 'now' : 'later';
        const locked = index === STEP_LABELS.length - 1 && state !== 'done' && done < 4;
        return (
          <li key={label} aria-current={state === 'now' ? 'step' : undefined} className="flex min-w-0 flex-[1_1_10.5rem] items-center gap-2.5">
            <span
              aria-hidden
              className={cn(
                'grid size-8.5 shrink-0 place-items-center rounded-full text-[0.8125rem] font-semibold',
                state === 'done' ? 'sf-glass-dark' : state === 'now' && !locked ? 'border-[2.5px] border-[var(--sf-ink)] bg-white' : 'bg-black/[0.07] text-[var(--sf-muted)]',
              )}
            >
              {state === 'done' ? <Check size={16} strokeWidth={2.2} /> : locked ? <Lock size={15} /> : index + 1}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className={cn('text-[0.9375rem] font-semibold tracking-tight', state === 'later' && 'text-[var(--sf-muted)]')}>{label}</span>
              <span className="text-xs text-[var(--sf-muted)]">{details[index] ?? ''}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
