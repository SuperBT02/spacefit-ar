import { useId } from 'react';
import { MATERIAL_PRESET_LIST, resolveMaterial, type MaterialSpec } from '@spacefit/core/scene';
import { cn } from '@/lib/cn';

interface MaterialPickerProps {
  value: MaterialSpec;
  /** `coalesce` : vrai pendant un réglage continu (curseur, pipette) à fusionner dans l'historique. */
  onChange: (material: MaterialSpec, coalesce: boolean) => void;
}

/** Bibliothèque de matières PBR + réglages fins : couleur, rugosité, métallicité. */
export function MaterialPicker({ value, onChange }: MaterialPickerProps) {
  const resolved = resolveMaterial(value);
  const colorId = useId();

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-5 gap-x-1.5 gap-y-2.5" role="radiogroup" aria-label="Matière">
        {MATERIAL_PRESET_LIST.map((preset) => {
          const selected = preset.id === value.preset;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={selected}
              title={preset.label}
              // Choisir une matière repart de ses réglages d'origine.
              onClick={() => onChange({ preset: preset.id }, false)}
              className="flex min-w-0 flex-col items-center gap-1 text-[0.625rem] leading-tight font-semibold text-ink-soft"
            >
              <span
                className={cn(
                  'size-11 rounded-xl ring-1 ring-ink/15 transition-shadow',
                  selected && 'ring-2 ring-brand ring-offset-2 ring-offset-surface',
                )}
                style={{
                  background:
                    preset.metalness > 0.5
                      ? `linear-gradient(135deg, ${preset.color}, #ffffff 45%, ${preset.color} 70%)`
                      : preset.color,
                  opacity: preset.opacity < 1 ? 0.75 : 1,
                }}
              />
              <span className="w-full truncate text-center">{preset.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3">
        <label htmlFor={colorId} className="flex-1 text-xs font-semibold text-ink-soft">
          Couleur
        </label>
        <span className="text-xs font-semibold uppercase tabular-nums">{resolved.color}</span>
        <input
          id={colorId}
          type="color"
          value={resolved.color}
          onChange={(event) => onChange({ ...value, color: event.target.value }, true)}
          className="size-11 cursor-pointer rounded-lg border border-white/70 bg-white/55 p-0.5"
        />
      </div>

      <Slider
        label="Rugosité"
        value={resolved.roughness}
        onChange={(roughness) => onChange({ ...value, roughness }, true)}
      />
      <Slider
        label="Métallicité"
        value={resolved.metalness}
        onChange={(metalness) => onChange({ ...value, metalness }, true)}
      />
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

function Slider({ label, value, onChange }: SliderProps) {
  const id = useId();
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs font-semibold text-ink-soft">
        <label htmlFor={id}>{label}</label>
        <span className="font-semibold text-ink tabular-nums">{value.toFixed(2).replace('.', ',')}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="h-6 w-full accent-brand"
      />
    </div>
  );
}
