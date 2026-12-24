import { cm } from '@spacefit/core/units';
import { normalizeText } from '@/lib/format';
import { CATEGORY_LABELS, MANUFACTURERS } from './data/manufacturers';
import type { CategoryId, ManufacturerId, Product } from './data/types';

export type SortKey = 'pertinence' | 'prix-asc' | 'prix-desc' | 'largeur-asc' | 'largeur-desc';

export interface CatalogFilters {
  query: string;
  category: CategoryId | null;
  manufacturer: ManufacturerId | null;
  /** Dimensions maximales saisies par l'utilisateur, en CENTIMÈTRES (`null` = sans limite). */
  maxWidthCm: number | null;
  maxDepthCm: number | null;
  maxHeightCm: number | null;
  sort: SortKey;
}

export const EMPTY_FILTERS: CatalogFilters = {
  query: '',
  category: null,
  manufacturer: null,
  maxWidthCm: null,
  maxDepthCm: null,
  maxHeightCm: null,
  sort: 'pertinence',
};

export function countActiveFilters(filters: CatalogFilters): number {
  return [
    filters.category,
    filters.manufacturer,
    filters.maxWidthCm,
    filters.maxDepthCm,
    filters.maxHeightCm,
  ].filter((value) => value !== null).length;
}

function searchableText(product: Product): string {
  return normalizeText(
    [
      product.name,
      product.kind,
      product.reference,
      product.tagline,
      MANUFACTURERS[product.manufacturerId].name,
      CATEGORY_LABELS[product.category],
      ...product.finishes.map((finish) => finish.label),
    ].join(' '),
  );
}

// Tolérance d'un dixième de millimètre : « largeur max 180 » doit accepter un meuble de 180 cm.
const EPSILON = 0.0001;
const fits = (value: number, maxCm: number | null): boolean => maxCm === null || value <= cm(maxCm) + EPSILON;

export function filterProducts(products: readonly Product[], filters: CatalogFilters): Product[] {
  const terms = normalizeText(filters.query).split(/\s+/).filter(Boolean);

  const result = products.filter((product) => {
    if (filters.category && product.category !== filters.category) return false;
    if (filters.manufacturer && product.manufacturerId !== filters.manufacturer) return false;
    if (!fits(product.dimensions.width, filters.maxWidthCm)) return false;
    if (!fits(product.dimensions.depth, filters.maxDepthCm)) return false;
    if (!fits(product.dimensions.height, filters.maxHeightCm)) return false;
    if (terms.length > 0) {
      const text = searchableText(product);
      if (!terms.every((term) => text.includes(term))) return false;
    }
    return true;
  });

  switch (filters.sort) {
    case 'prix-asc':
      return result.sort((a, b) => a.priceEUR - b.priceEUR);
    case 'prix-desc':
      return result.sort((a, b) => b.priceEUR - a.priceEUR);
    case 'largeur-asc':
      return result.sort((a, b) => a.dimensions.width - b.dimensions.width);
    case 'largeur-desc':
      return result.sort((a, b) => b.dimensions.width - a.dimensions.width);
    case 'pertinence':
      return result;
  }
}
