import { describe, expect, it } from 'vitest';
import { PRODUCTS } from './data/products';
import { countActiveFilters, EMPTY_FILTERS, filterProducts } from './filterProducts';

const names = (filters: Partial<typeof EMPTY_FILTERS>) =>
  filterProducts(PRODUCTS, { ...EMPTY_FILTERS, ...filters }).map((product) => product.name);

describe('filterProducts', () => {
  it('returns everything without filters', () => {
    expect(names({})).toHaveLength(PRODUCTS.length);
  });

  it('filters by category and manufacturer', () => {
    expect(names({ category: 'assises' })).toEqual(['Aalto', 'Coque']);
    expect(names({ manufacturer: 'atelier-brume' })).toEqual(['Galet', 'Horizon']);
    expect(names({ category: 'tables', manufacturer: 'atelier-brume' })).toEqual(['Galet']);
  });

  it('keeps products that fit exactly in the max dimensions (cm)', () => {
    expect(names({ maxWidthCm: 180 })).toContain('Horizon'); // 180 cm pile
    expect(names({ maxWidthCm: 180 })).not.toContain('Aalto'); // 220 cm
    expect(names({ maxWidthCm: 179 })).not.toContain('Horizon');
    expect(names({ maxWidthCm: 160, maxHeightCm: 80, maxDepthCm: 60 })).toEqual(['Galet', 'Rive']);
  });

  it('searches without accents or case, across name, kind, maker and finishes', () => {
    expect(names({ query: 'CANAPE' })).toEqual(['Aalto']);
    expect(names({ query: 'severin armoire' })).toEqual(['Havre']);
    expect(names({ query: 'ilot' })).toEqual(['Monolithe']);
    expect(names({ query: 'terracotta' })).toEqual(['Aalto', 'Rive']);
    expect(names({ query: 'introuvable' })).toEqual([]);
  });

  it('sorts by price and width', () => {
    expect(names({ sort: 'prix-asc' })[0]).toBe('Galet');
    expect(names({ sort: 'prix-desc' })[0]).toBe('Monolithe');
    expect(names({ sort: 'largeur-desc' })[0]).toBe('Aalto');
  });

  it('counts active filters, ignoring search and sort', () => {
    expect(countActiveFilters(EMPTY_FILTERS)).toBe(0);
    expect(countActiveFilters({ ...EMPTY_FILTERS, query: 'x', category: 'tables', maxWidthCm: 120 })).toBe(2);
  });
});
