import { Check, ChevronDown, Ruler } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '@/lib/cn';
import { hasSpace, useFitStore, type SpaceCm } from '@/stores/fitStore';

interface SlotBarProps {
  /** Meubles qui tiennent dans l'emplacement, parmi ceux affichés avant ce tri. */
  fitting: number;
  total: number;
  fitsOnly: boolean;
  onFitsOnlyChange: (value: boolean) => void;
}

const FIELDS: ReadonlyArray<{ key: keyof SpaceCm; label: string; placeholder: string }> = [
  { key: 'width', label: 'Largeur', placeholder: '200' },
  { key: 'depth', label: 'Profondeur', placeholder: '90' },
  { key: 'height', label: 'Hauteur', placeholder: '205' },
];

/**
 * « Mon emplacement » : la place disponible, saisie une fois et gardée sur l'appareil. Chaque
 * meuble du catalogue reçoit alors son verdict, le même que sur sa fiche.
 */
export function SlotBar({ fitting, total, fitsOnly, onFitsOnlyChange }: SlotBarProps) {
  const space = useFitStore((state) => state.space);
  const setSpace = useFitStore((state) => state.setSpace);
  const [open, setOpen] = useState(false);
  const filled = hasSpace(space);
  const fieldsId = useId();
  const summary = filled ? `${FIELDS.map((field) => space[field.key] ?? '…').join(' × ')} cm` : 'Indiquez votre place';

  return (
    <section
      aria-label="Mon emplacement"
      className="sf-glass sf-rise flex flex-col gap-2.5 rounded-[1.4rem] p-1.5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-3 lg:rounded-[2.25rem] lg:p-2.5"
      style={{ animationDelay: '0.1s' }}
    >
      {/* Téléphone : une ligne de résumé, qui déplie les trois champs. */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={fieldsId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11.5 items-center gap-2.5 rounded-2xl pr-1.5 pl-2.5 text-left lg:hidden"
      >
        <Ruler size={18} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[0.8125rem] text-ink-soft">
          Emplacement <span className="font-semibold text-ink">{summary}</span>
        </span>
        {filled ? (
          <span className="inline-flex h-8.5 items-center rounded-xl bg-white/70 px-2.5 text-xs font-semibold whitespace-nowrap">
            {fitting} sur {total}
          </span>
        ) : null}
        <ChevronDown size={16} aria-hidden className={cn('transition-transform', open && 'rotate-180')} />
      </button>

      <span aria-hidden className="sf-glass-dark hidden size-12 shrink-0 place-items-center rounded-full lg:grid">
        <Ruler size={20} />
      </span>
      <div className="mr-2 hidden flex-col lg:flex">
        <span className="text-base font-semibold tracking-[-0.02em]">Mon emplacement</span>
        <span className="text-xs text-muted">La place disponible chez vous</span>
      </div>

      <div id={fieldsId} className={cn('flex-wrap gap-2 px-1 pb-1 lg:flex lg:p-0', open ? 'flex' : 'hidden')}>
        {FIELDS.map((field) => (
          <label key={field.key} className="inline-flex h-12 flex-1 items-center gap-2 rounded-full bg-white/60 px-4 text-[0.8125rem] whitespace-nowrap text-muted lg:flex-none">
            {field.label}
            <input
              type="number"
              inputMode="decimal"
              min={1}
              placeholder={field.placeholder}
              value={space[field.key] ?? ''}
              onChange={(event) => {
                const next = event.target.valueAsNumber;
                setSpace({ [field.key]: Number.isFinite(next) && next > 0 ? next : null });
              }}
              className="w-full min-w-8 bg-transparent text-right text-base font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted lg:w-12"
            />
            <span className="text-ink-soft">cm</span>
          </label>
        ))}
      </div>

      <div className="hidden flex-1 lg:block" />
      {filled ? (
        <>
          <p className="hidden text-[0.9375rem] font-medium whitespace-nowrap lg:block" aria-live="polite">
            <span className="text-[1.625rem] font-semibold tracking-[-0.04em]">{fitting}</span> {fitting > 1 ? 'meubles' : 'meuble'} sur {total}{' '}
            {fitting > 1 ? 'rentrent' : 'rentre'}
          </p>
          <button
            type="button"
            aria-pressed={fitsOnly}
            onClick={() => onFitsOnlyChange(!fitsOnly)}
            className={cn(
              'min-h-12 items-center justify-center gap-2 rounded-full px-4.5 text-sm font-medium whitespace-nowrap transition-colors lg:inline-flex',
              open ? 'inline-flex' : 'hidden',
              fitsOnly ? 'sf-glass-dark' : 'bg-white/70 text-ink hover:bg-white',
            )}
          >
            <Check size={16} strokeWidth={2.2} aria-hidden />
            Seulement ceux qui rentrent
          </button>
        </>
      ) : (
        <p className="hidden pr-3 text-sm text-ink-soft lg:block">Saisissez une cote : chaque meuble dira s’il rentre.</p>
      )}
    </section>
  );
}
