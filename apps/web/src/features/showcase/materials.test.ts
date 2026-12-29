import { DocBuilder } from '@spacefit/core/scene/builder';
import { describe, expect, it } from 'vitest';
import { describeMaterials, documentParts, refLabel, refToSpec, sameRef, specToRef, withSelection } from './materials';

const doc = new DocBuilder('c_test', 'Buffet')
  .material('bois', { preset: 'oak' })
  .material('pieds', { preset: 'blackMetal' })
  .box('Caisse', { w: 1.6, d: 0.45, h: 0.68 }, [0, 0.46, 0], 'bois')
  .box('Pied', { w: 0.04, d: 0.04, h: 0.12 }, [0, 0.06, 0], 'pieds')
  .build({ source: 'studio' });

const OPTIONS = { bois: { label: 'Bois', options: [{ material: 'oak' }, { material: 'walnut' }, { material: 'matiere-inconnue' }] } };

describe('showcase materials', () => {
  it('lists the parts of a document with their current material', () => {
    expect(documentParts(doc)).toEqual([
      { part: 'bois', current: { material: 'oak' } },
      { part: 'pieds', current: { material: 'blackMetal' } },
    ]);
  });

  it('applies the chosen option to its part only, and leaves the original untouched', () => {
    const changed = withSelection(doc, OPTIONS, { bois: 1 });
    expect(Object.values(changed.materials).map((spec) => spec.preset)).toEqual(['walnut', 'blackMetal']);
    expect(Object.values(doc.materials).map((spec) => spec.preset)).toEqual(['oak', 'blackMetal']);
    expect(changed.nodes).toBe(doc.nodes);
  });

  it('keeps the original material when the engine does not know the reference', () => {
    expect(Object.values(withSelection(doc, OPTIONS, { bois: 2 }).materials)[0]?.preset).toBe('oak');
    expect(refToSpec({ material: 'matiere-inconnue' })).toBeNull();
    expect(refLabel({ material: 'matiere-inconnue' })).toBe('matiere-inconnue');
  });

  it('round-trips a tinted material and compares references', () => {
    const ref = specToRef({ preset: 'lacquer', color: '#F2F0EA' });
    expect(refToSpec(ref)).toEqual({ preset: 'lacquer', color: '#F2F0EA' });
    expect(sameRef(ref, { material: 'lacquer', tint: '#f2f0ea' })).toBe(true);
    expect(sameRef(ref, { material: 'lacquer' })).toBe(false);
  });

  it('describes a resolved choice in words', () => {
    expect(describeMaterials({ bois: { material: 'walnut' } }, OPTIONS)).toBe('Bois : Noyer');
  });
});
