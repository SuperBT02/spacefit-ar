import { describe, expect, it } from 'vitest';
import { computeExactBounds } from '@spacefit/core/csg';
import { countPrimitives, InvalidShareLinkError, isSceneDocument, packDocument, unpackDocument } from '@spacefit/core/scene';
import { PRODUCTS } from '@/features/catalog/data/products';
import { TEMPLATES } from './templates';

describe('création encodée dans un lien', () => {
  const documents = [
    ...TEMPLATES.map((template) => [template.label, template.create()] as const),
    ...PRODUCTS.map((product) => [product.name, product.build(product.finishes[0].materials)] as const),
  ];

  it.each(documents)('restitue « %s » à l’identique', (_name, doc) => {
    const payload = packDocument(doc);
    const restored = unpackDocument(payload);
    expect(isSceneDocument(restored)).toBe(true);
    expect(restored.name).toBe(doc.name);
    expect(restored.id).not.toBe(doc.id);
    expect(countPrimitives(restored)).toBe(countPrimitives(doc));
    expect(computeExactBounds(restored)).toEqual(computeExactBounds(doc));
    // Ré-encoder le document restitué redonne exactement le même lien.
    expect(packDocument(restored)).toBe(payload);
  });

  it('reste assez court pour un QR code sur les modèles du Studio', () => {
    for (const template of TEMPLATES) expect(packDocument(template.create()).length).toBeLessThan(900);
  });

  it('n’utilise que des caractères sûrs dans une adresse', () => {
    expect(packDocument(TEMPLATES[0]!.create())).toMatch(/^1\.[A-Za-z0-9_-]+$/);
  });

  it('refuse un lien tronqué, forgé ou d’une autre version', () => {
    const payload = packDocument(TEMPLATES[0]!.create());
    expect(() => unpackDocument(payload.slice(0, payload.length - 20))).toThrow(InvalidShareLinkError);
    expect(() => unpackDocument('1.pas-du-base64-compressé')).toThrow(InvalidShareLinkError);
    expect(() => unpackDocument(`2.${payload.slice(2)}`)).toThrow(InvalidShareLinkError);
    expect(() => unpackDocument('')).toThrow(InvalidShareLinkError);
  });
});
