import type { MaterialOptions, MaterialSelection } from '@spacefit/contracts';
import { refLabel, refSwatch } from '../materials';
import { SHOWCASE_TEXT as T } from '../messages';

interface MaterialPickerProps {
  options: MaterialOptions;
  selection: MaterialSelection;
  /** `part` : la partie dont la matière vient de changer. */
  onChange: (selection: MaterialSelection, part: string) => void;
}

/** Choix de la matière par partie du meuble, limité à ce que l'artisan propose. */
export function MaterialPicker({ options, selection, onChange }: MaterialPickerProps) {
  const parts = Object.entries(options).filter(([, part]) => part.options.length > 1);
  if (parts.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {parts.map(([part, { label, options: refs }]) => {
        const chosen = selection[part] ?? 0;
        return (
          <div key={part} className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[0.8125rem] font-semibold">{T.materialOf(label, refs[chosen] ? refLabel(refs[chosen]) : '')}</span>
            <div role="group" aria-label={T.chooseMaterial(label)} className="flex items-center gap-0.5">
              {refs.map((ref, index) => (
                <button
                  key={index}
                  type="button"
                  aria-label={refLabel(ref)}
                  aria-pressed={index === chosen}
                  title={refLabel(ref)}
                  onClick={() => onChange({ ...selection, [part]: index }, part)}
                  className="grid size-11 place-items-center rounded-full"
                >
                  <span
                    className={`size-7 rounded-full border border-black/20 ${index === chosen ? 'outline-2 outline-offset-2 outline-[var(--sf-ink)]' : ''}`}
                    style={{ background: refSwatch(ref) }}
                  />
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
