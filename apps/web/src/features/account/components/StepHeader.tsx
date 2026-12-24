import { ChevronLeft, X } from 'lucide-react';
import { Link } from 'react-router';
import { ACCOUNT_TEXT } from '../messages';

interface StepHeaderProps {
  current: number;
  total: number;
  onBack?: () => void;
  /** Destination du bouton de fermeture. */
  closeTo: string;
}

const ROUND = 'acct-glass grid size-11.5 shrink-0 place-items-center rounded-full';

/** En-tête d'un parcours par étapes : retour, pilule de progression, fermeture. */
export function StepHeader({ current, total, onBack, closeTo }: StepHeaderProps) {
  const label = ACCOUNT_TEXT.step(current, total);
  return (
    <div className="flex items-center gap-2.5">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label={ACCOUNT_TEXT.back} className={ROUND}>
          <ChevronLeft size={20} aria-hidden />
        </button>
      ) : (
        <span aria-hidden className="size-11.5 shrink-0" />
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={current}
        className="acct-glass relative flex h-11.5 flex-1 items-center justify-center overflow-hidden rounded-full text-sm font-medium"
      >
        <span
          aria-hidden
          className="acct-glass-dark absolute inset-y-0 left-0 rounded-full transition-[width] duration-700"
          style={{ width: `${Math.round((current / total) * 100)}%` }}
        />
        <span className="relative rounded-full bg-white/85 px-3 py-1">{label}</span>
      </div>
      <Link to={closeTo} aria-label={ACCOUNT_TEXT.close} className={ROUND}>
        <X size={19} aria-hidden />
      </Link>
    </div>
  );
}
