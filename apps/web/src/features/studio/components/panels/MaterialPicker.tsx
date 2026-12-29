import { useId } from 'react';
import { finishesFor, isLegacyPreset, isMaterialFinishId, resolveMaterial, WOOD_STAINS, type MaterialSpec } from '@spacefit/core/scene';
import { MaterialLibraryGrid } from '@/features/materials/MaterialLibraryGrid';
import { cn } from '@/lib/cn';

interface MaterialPickerProps {
  value: MaterialSpec;
  /** `coalesce` : vrai pendant un réglage continu (curseur, pipette) à fusionner dans l'historique. */
  onChange: (material: MaterialSpec, coalesce: boolean) => void;
}

function without(spec: MaterialSpec, key: 'finish' | 'color'): MaterialSpec {
  const copy = { ...spec };
  delete copy[key];
  return copy;
}

/** Bibliothèque de matières PBR + réglages fins : couleur, rugosité, métallicité. */
export function MaterialPicker({ value, onChange }: MaterialPickerProps) {
  const resolved = resolveMaterial(value);
  const colorId = useId();
  const finishId = useId();
  const finishes = finishesFor(value.preset);
  // Une matière dont la couleur est dans la texture (bois, pierre, métal) n'a de teinte que si on lui en pose une.
  const shownColor = resolved.source && !resolved.tintable && resolved.source !== 'plain' ? (resolved.tint ?? '#ffffff') : resolved.color;

  return (
    <div className="flex flex-col gap-4">
      {/* Choisir une matière repart de ses réglages d'origine. */}
      <MaterialLibraryGrid label="Familles de matières" value={value.preset} onPick={(preset) => onChange({ preset }, false)} />
      {isLegacyPreset(value.preset) ? (
        <p className="text-xs leading-snug text-ink-soft">
          Matière actuelle : {resolved.label} (ancienne bibliothèque). Elle reste telle quelle tant que vous n’en choisissez pas une autre.
        </p>
      ) : null}

      {finishes.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={finishId} className="text-xs font-semibold text-ink-soft">
            Finition
          </label>
          <select
            id={finishId}
            value={value.finish ?? ''}
            onChange={(event) => {
              const rest = without(value, 'finish');
              const next = event.target.value;
              onChange(isMaterialFinishId(next) ? { ...rest, finish: next } : rest, false);
            }}
            className="min-h-11 rounded-lg border border-white/70 bg-white/55 px-3 text-sm"
          >
            <option value="">Naturelle</option>
            {finishes.map((finish) => (
              <option key={finish.id} value={finish.id}>
                {finish.label}
              </option>
            ))}
          </select>
          <div role="group" aria-label="Teinte du bois" className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={value.color === undefined}
              onClick={() => {
                onChange(without(value, 'color'), false);
              }}
              className={cn('min-h-11 rounded-full px-3.5 text-[0.8125rem] font-semibold', value.color === undefined ? 'bg-ink text-white' : 'bg-white/60 text-ink-soft')}
            >
              Sans teinte
            </button>
            {WOOD_STAINS.map((stain) => (
              <button
                key={stain.color}
                type="button"
                aria-pressed={value.color === stain.color}
                onClick={() => onChange({ ...value, color: stain.color }, false)}
                className={cn('inline-flex min-h-11 items-center gap-2 rounded-full pr-3.5 pl-2 text-[0.8125rem] font-semibold', value.color === stain.color ? 'bg-ink text-white' : 'bg-white/60 text-ink-soft')}
              >
                <span aria-hidden className="size-6 rounded-full ring-1 ring-ink/15" style={{ background: stain.color }} />
                {stain.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <label htmlFor={colorId} className="flex-1 text-xs font-semibold text-ink-soft">
          {resolved.family === 'Bois' && resolved.source ? 'Teinte libre' : 'Couleur'}
        </label>
        <span className="text-xs font-semibold uppercase tabular-nums">{shownColor}</span>
        <input
          id={colorId}
          type="color"
          value={shownColor}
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
