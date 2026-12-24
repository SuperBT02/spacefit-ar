import { ArrowRight, Search, SlidersHorizontal, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { Button } from '@/ui';
import { CatalogFilters } from './components/CatalogFilters';
import { ProductCard } from './components/ProductCard';
import { PRODUCTS } from './data/products';
import { countActiveFilters, filterProducts, type SortKey } from './filterProducts';
import { useCatalogFilters } from './hooks/useCatalogFilters';

const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'pertinence', label: 'Sélection' },
  { value: 'prix-asc', label: 'Prix croissant' },
  { value: 'prix-desc', label: 'Prix décroissant' },
  { value: 'largeur-asc', label: 'Du plus étroit au plus large' },
  { value: 'largeur-desc', label: 'Du plus large au plus étroit' },
];

export function CatalogPage() {
  const { filters, setFilter, resetFilters } = useCatalogFilters();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const products = useMemo(() => filterProducts(PRODUCTS, filters), [filters]);
  const activeCount = countActiveFilters(filters);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <header className="mb-6 flex flex-col gap-5 lg:mb-10 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="mb-2 text-sm font-semibold text-brand">Catalogue fabricants</p>
          <h1 className="text-3xl leading-[1.1] font-extrabold tracking-tight text-balance sm:text-4xl">
            Du mobilier aux cotes réelles, à essayer chez vous.
          </h1>
          <p className="mt-3 text-base text-ink-soft text-pretty">
            Chaque modèle 3D est construit aux dimensions exactes du fabricant. Indiquez la place dont vous
            disposez, puis testez le meuble dans votre pièce à l’échelle 1:1.
          </p>
        </div>

        <div className="relative w-full lg:max-w-sm">
          <Search
            size={18}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={filters.query}
            onChange={(event) => setFilter('query', event.target.value)}
            placeholder="Canapé, chêne, Nordhem…"
            aria-label="Rechercher dans le catalogue"
            className="h-12 w-full rounded-full border border-line bg-surface pr-4 pl-11 text-base placeholder:text-muted focus:border-brand focus:outline-none"
          />
        </div>
      </header>

      <Link
        to="/sur-mesure"
        className="group mb-6 flex items-center gap-4 rounded-card border border-line bg-surface px-4 py-3.5 shadow-card transition hover:border-line-strong lg:mb-8"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand text-white">
          <SlidersHorizontal size={20} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold">Modèles réglables : Trame, Rive et Banquet à vos cotes exactes</span>
          <span className="block text-xs text-ink-soft text-pretty">
            Largeur, hauteur, travées, tablettes : la 3D suit chaque réglage, avec le verdict « ça rentre » et la fiche de débit.
          </span>
        </span>
        <ArrowRight size={18} className="shrink-0 text-ink-soft transition group-hover:translate-x-0.5" aria-hidden />
      </Link>

      <div className="lg:grid lg:grid-cols-[17.5rem_1fr] lg:gap-10">
        <aside
          id="catalog-filters"
          className={cn('mb-6 lg:sticky lg:top-24 lg:mb-0 lg:block lg:self-start', !filtersOpen && 'hidden')}
        >
          <div className="rounded-card border border-line bg-surface p-5 lg:border-0 lg:bg-transparent lg:p-0">
            <CatalogFilters filters={filters} onChange={setFilter} onReset={resetFilters} />
          </div>
        </aside>

        <section aria-label="Résultats">
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="shrink-0 text-sm whitespace-nowrap text-muted" aria-live="polite">
              <span className="font-bold text-ink">{products.length}</span>{' '}
              {products.length > 1 ? 'meubles' : 'meuble'}
            </p>

            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
                aria-controls="catalog-filters"
                className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold lg:hidden"
              >
                {filtersOpen ? <X size={16} aria-hidden /> : <SlidersHorizontal size={16} aria-hidden />}
                Filtres
                {activeCount > 0 && (
                  <span className="grid size-5 place-items-center rounded-full bg-brand text-xs text-white">
                    {activeCount}
                  </span>
                )}
              </button>

              <select
                value={filters.sort}
                onChange={(event) => setFilter('sort', event.target.value as SortKey)}
                aria-label="Trier les résultats"
                className="h-11 w-full max-w-40 min-w-0 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink focus:border-brand focus:outline-none sm:w-auto sm:max-w-none"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {products.length > 0 ? (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3">
              {products.map((product) => (
                <li key={product.id} className="contents">
                  <ProductCard product={product} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
              <h2 className="text-lg font-bold">Aucun meuble ne rentre dans ces critères</h2>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink-soft">
                Élargissez les dimensions maximales ou retirez un filtre. Vous pourrez aussi créer un meuble
                sur-mesure dans le Studio.
              </p>
              <Button variant="secondary" className="mt-5" onClick={resetFilters}>
                Tout réafficher
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
