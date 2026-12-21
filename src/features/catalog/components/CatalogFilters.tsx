import { RotateCcw } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Chip } from '@/ui';
import { CATEGORIES, MANUFACTURER_LIST } from '../data/manufacturers';
import { countActiveFilters, type CatalogFilters as Filters } from '../filterProducts';

interface CatalogFiltersProps {
  filters: Filters;
  onChange: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
  onReset: () => void;
}

type MaxKey = 'maxWidthCm' | 'maxDepthCm' | 'maxHeightCm';

const MAX_FIELDS: ReadonlyArray<{ key: MaxKey; label: string; placeholder: string }> = [
  { key: 'maxWidthCm', label: 'Largeur', placeholder: '180' },
  { key: 'maxDepthCm', label: 'Profondeur', placeholder: '60' },
  { key: 'maxHeightCm', label: 'Hauteur', placeholder: '200' },
];

/** Panneau de filtres : catégorie, fabricant, dimensions maximales de l'emplacement. */
export function CatalogFilters({ filters, onChange, onReset }: CatalogFiltersProps) {
  const active = countActiveFilters(filters);

  return (
    <div className="flex flex-col gap-7">
      <FilterGroup title="Catégorie">
        <div className="flex flex-wrap gap-2">
          <Chip selected={filters.category === null} onClick={() => onChange('category', null)}>
            Tout
          </Chip>
          {CATEGORIES.map((category) => (
            <Chip
              key={category.id}
              selected={filters.category === category.id}
              onClick={() => onChange('category', filters.category === category.id ? null : category.id)}
            >
              {category.label}
            </Chip>
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title="Fabricant">
        <div className="flex flex-wrap gap-2">
          {MANUFACTURER_LIST.map((manufacturer) => (
            <Chip
              key={manufacturer.id}
              selected={filters.manufacturer === manufacturer.id}
              onClick={() =>
                onChange('manufacturer', filters.manufacturer === manufacturer.id ? null : manufacturer.id)
              }
            >
              {manufacturer.name}
            </Chip>
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title="Mon emplacement" hint="Dimensions maximales disponibles, en cm.">
        <div className="grid grid-cols-3 gap-2">
          {MAX_FIELDS.map((field) => (
            <MaxDimensionInput
              key={field.key}
              label={field.label}
              placeholder={field.placeholder}
              value={filters[field.key]}
              onChange={(value) => onChange(field.key, value)}
            />
          ))}
        </div>
      </FilterGroup>

      {active > 0 && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-1 text-sm font-semibold text-brand hover:text-brand-strong"
        >
          <RotateCcw size={16} aria-hidden />
          Réinitialiser les filtres ({active})
        </button>
      )}
    </div>
  );
}

function FilterGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 text-sm font-bold">
        {title}
        {hint && <span className="mt-0.5 block text-xs font-normal text-muted">{hint}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

interface MaxDimensionInputProps {
  label: string;
  placeholder: string;
  value: number | null;
  onChange: (value: number | null) => void;
}

function MaxDimensionInput({ label, placeholder, value, onChange }: MaxDimensionInputProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">
        {label} max
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          placeholder={placeholder}
          value={value ?? ''}
          onChange={(event) => {
            const next = event.target.valueAsNumber;
            onChange(Number.isFinite(next) && next > 0 ? next : null);
          }}
          className="h-11 w-full rounded-xl border border-line bg-surface pr-9 pl-3 text-sm font-semibold placeholder:font-normal placeholder:text-muted/60 focus:border-brand focus:outline-none"
        />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">cm</span>
      </div>
    </div>
  );
}
