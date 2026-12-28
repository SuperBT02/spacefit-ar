import { useId } from 'react';
import { cn } from '@/lib/cn';
import { fromField } from '../format';

interface LengthFieldProps {
  label: string;
  /** Texte saisi, en centimètres. */
  value: string;
  onChange: (value: string) => void;
  /** Ligne sous le libellé (cote prévue, par exemple). */
  hint?: string;
  /** Texte à droite du libellé (écart avec la cote prévue). */
  aside?: string;
  asideAlert?: boolean;
}

/** Saisie d'une longueur en centimètres, à une décimale. La conversion en mètres passe par `core/units`. */
export function LengthField({ label, value, onChange, hint, aside, asideAlert = false }: LengthFieldProps) {
  const id = useId();
  const invalid = fromField(value) === undefined;
  return (
    <div className="flex min-h-13.5 items-center gap-2.5 rounded-2xl bg-white/55 py-1 pr-1 pl-3">
      <label htmlFor={id} className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        {hint ? <span className="text-xs text-[var(--sf-muted)]">{hint}</span> : null}
      </label>
      {aside ? <span className={cn('text-xs font-semibold whitespace-nowrap', asideAlert ? 'text-[var(--sf-signal)]' : 'text-[var(--sf-muted)]')}>{aside}</span> : null}
      <span className={cn('inline-flex h-11.5 items-center gap-1 rounded-xl border bg-white px-3', invalid ? 'border-[var(--sf-signal)]' : 'border-black/15')}>
        <input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={invalid}
          className="w-14 bg-transparent text-right text-base font-semibold tabular-nums"
        />
        <span aria-hidden className="text-[0.8125rem] text-[var(--sf-muted)]">
          cm
        </span>
      </span>
    </div>
  );
}
