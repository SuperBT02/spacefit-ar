import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';

interface NumberFieldProps {
  label: string;
  /** Valeur affichée, déjà convertie dans l'unité d'affichage. */
  value: number;
  unit: string;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  /** Pas des flèches haut/bas. */
  step?: number;
  disabled?: boolean;
  className?: string;
}

const display = (value: number) => String(Math.round(value * 100) / 100).replace('.', ',');

/**
 * Champ numérique pour la saisie exacte (cm, mm, degrés). La valeur n'est validée
 * qu'à Entrée ou à la sortie du champ : chaque saisie = une seule étape d'historique.
 * Accepte la virgule décimale ; Échap annule la saisie en cours.
 */
export function NumberField({ label, value, unit, onCommit, min, max, step = 1, disabled, className }: NumberFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  // Si la valeur change de l'extérieur (gizmo, annuler), la saisie en cours est abandonnée.
  useEffect(() => setDraft(null), [value]);

  const commit = (raw: string) => {
    setDraft(null);
    const parsed = Number(raw.replace(',', '.').replace(/\s/g, ''));
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed));
    if (Math.abs(clamped - value) > 1e-9) onCommit(clamped);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      commit(event.currentTarget.value);
      event.currentTarget.select();
    } else if (event.key === 'Escape') {
      setDraft(null);
      event.currentTarget.blur();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const direction = event.key === 'ArrowUp' ? 1 : -1;
      commit(String(value + direction * step * (event.shiftKey ? 10 : 1)));
    }
  };

  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className="mb-1 block truncate text-[0.6875rem] font-medium text-muted">
        {label}
      </label>
      <div
        className={cn(
          'flex h-11.5 items-center gap-1 rounded-2xl border border-white/75 bg-white/60 px-2.5 focus-within:border-ink',
          disabled && 'opacity-50',
        )}
      >
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          value={draft ?? display(value)}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => draft !== null && commit(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          className="w-full min-w-0 bg-transparent text-[0.9375rem] font-semibold text-ink outline-none"
        />
        <span className="text-[0.6875rem] text-muted">{unit}</span>
      </div>
    </div>
  );
}
