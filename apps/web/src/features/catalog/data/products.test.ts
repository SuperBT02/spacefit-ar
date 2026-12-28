import { describe, expect, it } from 'vitest';
import { computeBounds } from '@spacefit/core/geometry';
import { countPrimitives } from '@spacefit/core/scene';
import { PRODUCTS } from './products';

describe('catalogue — modèles procéduraux', () => {
  it('propose au moins 8 produits aux identifiants uniques', () => {
    expect(PRODUCTS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(PRODUCTS.map((p) => p.id)).size).toBe(PRODUCTS.length);
  });

  describe.each(PRODUCTS.map((product) => [product.kind, product] as const))('%s', (_kind, product) => {
    const doc = product.build(product.finishes[0].materials);
    const bounds = computeBounds(doc);

    it('a un modèle 3D aux dimensions exactes de la fiche (au 1/10 mm)', () => {
      expect(bounds.size.width).toBeCloseTo(product.dimensions.width, 4);
      expect(bounds.size.depth).toBeCloseTo(product.dimensions.depth, 4);
      expect(bounds.size.height).toBeCloseTo(product.dimensions.height, 4);
    });

    it('est posé au sol et centré sur son origine', () => {
      expect(bounds.min[1]).toBeCloseTo(0, 6);
      expect(bounds.center[0]).toBeCloseTo(0, 6);
      expect(bounds.center[2]).toBeCloseTo(0, 6);
    });

    it('fournit toutes les matières de chaque finition', () => {
      expect(countPrimitives(doc)).toBeGreaterThan(5);
      for (const finish of product.finishes) {
        expect(Object.keys(finish.materials).sort()).toEqual(Object.keys(doc.materials).sort());
      }
    });
  });
});

describe('catalogue — vignettes pré-rendues', () => {
  it('chaque produit a sa vignette statique (accueil sans moteur 3D)', () => {
    const files = Object.keys(import.meta.glob('../thumbnails/*.webp'));
    for (const product of PRODUCTS) {
      expect(files, `vignette manquante : ${product.id}.webp`).toContain(`../thumbnails/${product.id}.webp`);
    }
  });
});
