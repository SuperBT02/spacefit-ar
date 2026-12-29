import { describe, expect, it } from 'vitest';
import { MATERIAL_LIBRARY } from '@spacefit/core/scene';
import { albedoGamma, LIBRARY_PATTERNS, type Px } from './libraryPatterns';

const sample = (id: string, u: number, v: number): Px => {
  const preset = MATERIAL_LIBRARY.find((entry) => entry.id === id);
  const factory = LIBRARY_PATTERNS[id as keyof typeof LIBRARY_PATTERNS];
  if (!preset || !factory) throw new Error(`Motif manquant : ${id}`);
  const px: Px = { r: 0, g: 0, b: 0, h: 0, ro: 0 };
  factory(preset)(u, v, px);
  return { ...px };
};

describe('library patterns', () => {
  const generated = MATERIAL_LIBRARY.filter((preset) => preset.source === 'generated');

  it('has a pattern for every generated material, and only for those', () => {
    expect(generated.map((preset) => preset.id).sort()).toEqual(Object.keys(LIBRARY_PATTERNS).sort());
  });

  it('stays in range and tiles edge to edge', () => {
    for (const preset of generated) {
      for (const t of [0.137, 0.5, 0.863]) {
        const inside = sample(preset.id, t, 1 - t);
        for (const value of [inside.h, inside.ro]) {
          expect(value, preset.id).toBeGreaterThanOrEqual(-0.5);
          expect(value, preset.id).toBeLessThanOrEqual(1.5);
        }
        expect(Number.isFinite(inside.r + inside.g + inside.b), preset.id).toBe(true);
        // Périodicité : le bord gauche vaut le bord droit, le bas vaut le haut.
        const left = sample(preset.id, 0, t);
        const right = sample(preset.id, 1, t);
        const bottom = sample(preset.id, t, 0);
        const top = sample(preset.id, t, 1);
        for (const key of ['r', 'g', 'b', 'h', 'ro'] as const) {
          expect(left[key], `${preset.id} u ${key}`).toBeCloseTo(right[key], 4);
          expect(bottom[key], `${preset.id} v ${key}`).toBeCloseTo(top[key], 4);
        }
      }
    }
  });

  it('keeps tintable materials around white so the tint carries the colour', () => {
    for (const preset of generated.filter((entry) => entry.tintable)) {
      const px = sample(preset.id, 0.31, 0.47);
      expect(Math.abs(px.r - px.g) + Math.abs(px.g - px.b), preset.id).toBeLessThan(0.02);
      expect(albedoGamma(preset)).toBe(1);
    }
  });
});
