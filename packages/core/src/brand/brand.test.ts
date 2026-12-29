import { describe, expect, it } from 'vitest';
import { AA_TEXT, contrast, correctForContrast, isHex, luminance, resolveBrand } from './index';

const GROUND = '#e4e6e9';

describe('brand colours (EF-41)', () => {
  it('measures contrast as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#1f4a3d', '#ffffff')).toBeCloseTo(9.98, 1);
    expect(luminance('#ffffff')).toBeCloseTo(1, 5);
  });

  it('keeps a readable colour as it is', () => {
    expect(correctForContrast('#1f4a3d', GROUND)).toMatchObject({ color: '#1f4a3d', corrected: false });
  });

  it('darkens a pale colour until it reads on a light ground, keeping its hue', () => {
    const fixed = correctForContrast('#f2d57a', GROUND);
    expect(fixed.corrected).toBe(true);
    expect(contrast(fixed.color, GROUND)).toBeGreaterThanOrEqual(AA_TEXT);
    // Toujours un jaune : le rouge domine le vert, qui domine le bleu.
    const [red, green, blue] = [1, 3, 5].map((start) => parseInt(fixed.color.slice(start, start + 2), 16));
    expect(red).toBeGreaterThan(green ?? 0);
    expect(green).toBeGreaterThan(blue ?? 0);
    // La correction s'arrête dès que le seuil est atteint : elle ne noircit pas la teinte.
    expect(fixed.ratio).toBeLessThan(5.2);
  });

  it('lightens a dark colour on a dark ground', () => {
    const fixed = correctForContrast('#222222', '#101010');
    expect(fixed.corrected).toBe(true);
    expect(contrast(fixed.color, '#101010')).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('resolves a brand and reports what it adjusted', () => {
    const brand = resolveBrand({ primary: '#1f4a3d', accent: '#f2d57a' }, GROUND);
    expect(brand.primary).toBe('#1f4a3d');
    expect(brand.onPrimary).toBe('#ffffff');
    expect(brand.accent).toBe('#f2d57a');
    expect(brand.onAccent).toBe('#0e0e0e');
    expect(contrast(brand.accentText, GROUND)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(brand.notices).toMatchObject([{ field: 'accent', chosen: '#f2d57a', chosenRatio: 1.2 }]);
  });

  it('adjusts a primary colour that would vanish on the page', () => {
    const brand = resolveBrand({ primary: '#e9e9e9', accent: '#e8541a' }, GROUND);
    expect(contrast(brand.primary, GROUND)).toBeGreaterThanOrEqual(3);
    expect(contrast(brand.onPrimary, brand.primary)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(brand.notices.map((notice) => notice.field)).toEqual(['primary', 'accent']);
  });

  it('reports nothing for the default SpaceFit colours on buttons', () => {
    expect(resolveBrand({ primary: '#0e0e0e', accent: '#7a5b00' }, GROUND).notices).toEqual([]);
  });

  it('recognises a colour written as #rrggbb only', () => {
    expect(isHex('#1F4A3D')).toBe(true);
    expect(isHex('1f4a3d')).toBe(false);
    expect(isHex('#fff')).toBe(false);
  });
});
