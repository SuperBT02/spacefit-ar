import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { CATEGORIES, MANUFACTURERS } from '../data/manufacturers';
import type { CategoryId, ManufacturerId } from '../data/types';
import { EMPTY_FILTERS, type CatalogFilters, type SortKey } from '../filterProducts';

const SORT_KEYS: readonly SortKey[] = ['pertinence', 'prix-asc', 'prix-desc', 'largeur-asc', 'largeur-desc'];

/** Clés d'URL de chaque filtre : un catalogue filtré se partage par simple lien. */
const PARAM: Record<keyof CatalogFilters, string> = {
  query: 'q',
  category: 'categorie',
  manufacturer: 'fabricant',
  maxWidthCm: 'lmax',
  maxDepthCm: 'pmax',
  maxHeightCm: 'hmax',
  sort: 'tri',
};

function readNumber(params: URLSearchParams, key: string): number | null {
  const raw = params.get(key);
  if (raw === null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function readFilters(params: URLSearchParams): CatalogFilters {
  const category = params.get(PARAM.category);
  const manufacturer = params.get(PARAM.manufacturer);
  const sort = params.get(PARAM.sort);
  return {
    query: params.get(PARAM.query) ?? '',
    category: CATEGORIES.some((c) => c.id === category) ? (category as CategoryId) : null,
    manufacturer: manufacturer !== null && manufacturer in MANUFACTURERS ? (manufacturer as ManufacturerId) : null,
    maxWidthCm: readNumber(params, PARAM.maxWidthCm),
    maxDepthCm: readNumber(params, PARAM.maxDepthCm),
    maxHeightCm: readNumber(params, PARAM.maxHeightCm),
    sort: SORT_KEYS.includes(sort as SortKey) ? (sort as SortKey) : 'pertinence',
  };
}

/** État des filtres du catalogue, synchronisé avec l'URL (partage + bouton retour). */
export function useCatalogFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);

  const setFilter = useCallback(
    <K extends keyof CatalogFilters>(key: K, value: CatalogFilters[K]) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value === null || value === '' || value === EMPTY_FILTERS[key]) next.delete(PARAM[key]);
          else next.set(PARAM[key], String(value));
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const resetFilters = useCallback(() => setParams({}, { replace: true }), [setParams]);

  return { filters, setFilter, resetFilters };
}
