import { useId, useState } from 'react';
import {
  MATERIAL_FAMILIES,
  MATERIAL_FAMILY_LABELS,
  MATERIAL_LIBRARY,
  MATERIAL_PRESETS,
  type MaterialFamily,
  type MaterialPreset,
  type MaterialPresetId,
} from '@spacefit/core/scene';
import { cn } from '@/lib/cn';

interface MaterialLibraryGridProps {
  /** Matière actuelle ; une matière d'origine (hors bibliothèque) ne coche aucune case. */
  value?: MaterialPresetId | null;
  onPick: (preset: MaterialPresetId) => void;
  /** Restreint la grille à ces matières (palette de l'atelier). Absent : toute la bibliothèque. */
  allowed?: readonly MaterialPresetId[];
  label: string;
}

/** Pastille d'une matière : sa couleur, avec un reflet pour un métal et de la transparence pour un verre. */
export function materialSwatchStyle(preset: Pick<MaterialPreset, 'color' | 'metalness' | 'opacity'>, color = preset.color) {
  return {
    background: preset.metalness > 0.5 ? `linear-gradient(135deg, ${color}, #ffffff 45%, ${color} 70%)` : color,
    opacity: preset.opacity < 1 ? 0.75 : 1,
  };
}

/** Bibliothèque de matières rangée par famille : un onglet par famille, une grille de pastilles. */
export function MaterialLibraryGrid({ value, onPick, allowed, label }: MaterialLibraryGridProps) {
  const id = useId();
  const presets = allowed ? MATERIAL_LIBRARY.filter((preset) => allowed.includes(preset.id)) : MATERIAL_LIBRARY;
  const families = MATERIAL_FAMILIES.filter((family) => presets.some((preset) => preset.family === family));
  const current = value ? MATERIAL_PRESETS[value] : null;
  const [picked, setPicked] = useState<MaterialFamily | null>(null);
  const family = picked && families.includes(picked) ? picked : current && families.includes(current.family) ? current.family : (families[0] ?? 'Bois');

  return (
    <div className="flex flex-col gap-2.5">
      <div role="tablist" aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {families.map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            id={`${id}-${entry}`}
            aria-selected={entry === family}
            aria-controls={`${id}-panel`}
            onClick={() => setPicked(entry)}
            className={cn(
              'min-h-11 shrink-0 rounded-full px-3.5 text-[0.8125rem] font-semibold whitespace-nowrap',
              entry === family ? 'bg-ink text-white' : 'bg-white/60 text-ink-soft',
            )}
          >
            {MATERIAL_FAMILY_LABELS[entry]}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${family}`}>
        <div role="radiogroup" aria-label={MATERIAL_FAMILY_LABELS[family]} className="grid grid-cols-4 gap-x-1.5 gap-y-2.5">
          {presets
            .filter((preset) => preset.family === family)
            .map((preset) => {
              const selected = preset.id === value;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={preset.note ? `${preset.label} : ${preset.note}` : preset.label}
                  onClick={() => onPick(preset.id)}
                  className="flex min-h-11 min-w-0 flex-col items-center gap-1 text-[0.6875rem] leading-tight font-semibold text-ink-soft"
                >
                  <span
                    className={cn('size-11 rounded-xl ring-1 ring-ink/15', selected && 'ring-2 ring-ink ring-offset-2 ring-offset-white')}
                    style={materialSwatchStyle(preset)}
                  />
                  <span className="line-clamp-2 w-full text-center">{preset.label}</span>
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
}
