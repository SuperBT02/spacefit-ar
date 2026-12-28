import { describe, expect, it } from 'vitest';
import { guessFurnitureKind } from './kinds';

describe('furniture kind preset', () => {
  it('reads a kind from the file name, without accents or separators', () => {
    expect(guessFurnitureKind('buffet-4-portes.step')).toBe('buffet');
    expect(guessFurnitureKind('Table_basse_Galet.glb')).toBe('table basse');
    expect(guessFurnitureKind('Bibliothèque-niche.STEP')).toBe('étagère');
    expect(guessFurnitureKind('canapé.obj')).toBe('canapé');
  });

  it('does not find a kind inside another word', () => {
    expect(guessFurnitureKind('split-v2.stl')).toBe('autre');
    expect(guessFurnitureKind('piece-0042.step')).toBe('autre');
  });
});
