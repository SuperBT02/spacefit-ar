import { RotateCcw, Search } from 'lucide-react';
import { Chip } from '@/ui';
import { CATEGORIES, MANUFACTURER_LIST } from '../data/manufacturers';
import type { ManufacturerId } from '../data/types';
import { countActiveFilters, type CatalogFilters as Filters, type SortKey } from '../filterProducts';

interface CatalogFiltersProps {
  filters: Filters;
  onChange: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
  onReset: () => void;
}

const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'pertinence', label: 'Sélection' },
  { value: 'prix-asc', label: 'Prix croissant' },
  { value: 'prix-desc', label: 'Prix décroissant' },
  { value: 'largeur-asc', label: 'Du plus étroit au plus large' },
  { value: 'largeur-desc', label: 'Du plus large au plus étroit' },
];

const SELECT = 'sf-card flex min-h-11.5 items-center gap-2 rounded-2xl pr-2 pl-4 text-sm whitespace-nowrap text-muted';
const SELECT_INPUT = 'w-28 min-w-0 bg-transparent py-2 text-sm font-medium text-ink outline-none';

/** Ligne de filtres du catalogue : catégories, recherche, fabricant et tri. */
export function CatalogFilters({ filters, onChange, onReset }: CatalogFiltersProps) {
  const active = countActiveFilters(filters);

  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div role="group" aria-label="Catégorie" className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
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

      <div className="flex items-center gap-1.5 max-sm:[&>label:nth-of-type(2)]:hidden">
        <label className="sf-card flex min-h-11.5 min-w-0 flex-1 items-center gap-2 rounded-2xl px-3.5 xl:w-48 xl:flex-none">
          <Search size={17} aria-hidden className="shrink-0" />
          <input
            type="search"
            value={filters.query}
            onChange={(event) => onChange('query', event.target.value)}
            placeholder="Canapé, chêne, Nordhem…"
            aria-label="Rechercher dans le catalogue"
            className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted"
          />
        </label>
        <label className={SELECT}>
          <span className="max-sm:sr-only">Fabricant</span>
          <select
            aria-label="Fabricant"
            value={filters.manufacturer ?? ''}
            onChange={(event) => onChange('manufacturer', event.target.value === '' ? null : (event.target.value as ManufacturerId))}
            className={SELECT_INPUT}
          >
            <option value="">Tous</option>
            {MANUFACTURER_LIST.map((manufacturer) => (
              <option key={manufacturer.id} value={manufacturer.id}>
                {manufacturer.name}
              </option>
            ))}
          </select>
        </label>
        <label className={SELECT}>
          <span className="max-sm:sr-only">Trier</span>
          <select aria-label="Trier les résultats" value={filters.sort} onChange={(event) => onChange('sort', event.target.value as SortKey)} className={SELECT_INPUT}>
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {active > 0 && (
          <button
            type="button"
            onClick={onReset}
            aria-label={`Réinitialiser les filtres (${active})`}
            title="Réinitialiser les filtres"
            className="sf-card grid size-11.5 place-items-center rounded-2xl"
          >
            <RotateCcw size={16} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
