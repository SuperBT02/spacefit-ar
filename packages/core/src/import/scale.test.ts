import { describe, expect, it } from 'vitest';
import { orientSize, plausibleUnits, proposeScale, scaleFromKnownDimension, scaledSize, sourceAxis } from './scale';

const buffetMm = { width: 1600, depth: 450, height: 800 };

describe('import scale (EF-21)', () => {
  it('keeps the declared unit and stays silent when the size is plausible', () => {
    expect(proposeScale(buffetMm, 'mm', 'buffet')).toEqual({ unit: 'mm', alerts: [] });
  });

  it('flags a declared unit that gives an implausible piece of furniture', () => {
    // Chaise de 4,70 m : le fichier déclare le mètre à tort.
    expect(proposeScale({ width: 2.4, depth: 2.5, height: 4.7 }, 'm', 'chaise').alerts).toEqual(['implausible_size', 'outside_template']);
  });

  it('proposes the only plausible unit when the file declares none', () => {
    expect(plausibleUnits(buffetMm)).toEqual(['mm']);
    expect(proposeScale(buffetMm, null).unit).toBe('mm');
  });

  it('refuses to guess between two plausible units', () => {
    // 47 : une chaise de 47 cm ou un meuble de 47 pouces (1,19 m).
    expect(plausibleUnits({ width: 40, depth: 42, height: 47 })).toEqual(['cm', 'in']);
    expect(proposeScale({ width: 40, depth: 42, height: 47 }, null)).toEqual({ unit: null, alerts: ['ambiguous_unit'] });
  });

  it('flags a plausible size that does not fit the furniture kind', () => {
    // Chaise OBJ de 47 cm de haut : plausible pour un meuble, trop basse pour une chaise.
    expect(proposeScale({ width: 40, depth: 42, height: 47 }, 'cm', 'chaise').alerts).toEqual(['outside_template']);
  });

  it('snaps a typed dimension to the exact standard unit', () => {
    // 1598,7 lu, « 160 cm » saisi : l'unité est le millimètre, pas 1,6 / 1598,7.
    expect(scaleFromKnownDimension(1598.7, 1.6)).toEqual({ scale: 0.001, unit: 'mm' });
    expect(scaleFromKnownDimension(62.99, 1.6)).toEqual({ scale: 0.0254, unit: 'in' });
  });

  it('keeps a free scale when no standard unit matches', () => {
    const known = scaleFromKnownDimension(3.7, 1.6);
    expect(known.unit).toBeNull();
    expect(known.scale).toBeCloseTo(1.6 / 3.7, 12);
    expect(() => scaleFromKnownDimension(0, 1)).toThrow(RangeError);
  });

  it('swaps width and depth when a lateral side becomes the front', () => {
    expect(orientSize(buffetMm, 'back')).toEqual(buffetMm);
    expect(orientSize(buffetMm, 'left')).toEqual({ width: 450, depth: 1600, height: 800 });
    expect(sourceAxis('width', 'right')).toBe('depth');
    expect(sourceAxis('height', 'right')).toBe('height');
    expect(scaledSize(buffetMm, 0.001, 'right')).toEqual({ width: 0.45, depth: 1.6, height: 0.8 });
  });
});
