import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '@/features/catalog/data/products';
import { TEMPLATES } from './templates';
import { isSceneDocument } from '@spacefit/core/scene';

describe('isSceneDocument', () => {
  it('accepte les documents produits par l’application', () => {
    for (const product of PRODUCTS) expect(isSceneDocument(product.build(product.finishes[0].materials))).toBe(true);
    for (const template of TEMPLATES) expect(isSceneDocument(JSON.parse(JSON.stringify(template.create())))).toBe(true);
  });

  it('refuse ce qui n’est pas un document', () => {
    expect(isSceneDocument(null)).toBe(false);
    expect(isSceneDocument({ schemaVersion: 2 })).toBe(false);
    expect(isSceneDocument('{"schemaVersion":1}')).toBe(false);
  });

  it('refuse une référence vers un nœud ou une matière absents', () => {
    const doc = JSON.parse(JSON.stringify(TEMPLATES[0]?.create()));
    expect(isSceneDocument({ ...doc, rootIds: [...doc.rootIds, 'fantome'] })).toBe(false);
    expect(isSceneDocument({ ...doc, materials: {} })).toBe(false);
  });

  it('refuse une dimension nulle ou non numérique', () => {
    const doc = JSON.parse(JSON.stringify(TEMPLATES[1]?.create()));
    const first = Object.values(doc.nodes).find((node) => (node as { kind: string }).kind === 'primitive') as { shape: Record<string, unknown> };
    first.shape.height = 'grand';
    expect(isSceneDocument(doc)).toBe(false);
  });
});
