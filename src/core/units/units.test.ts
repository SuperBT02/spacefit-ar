import { describe, expect, it } from 'vitest';
import { cm, formatDimensions, formatLength, fromUnit, mm, snap, toCm, toMm } from './units';

describe('units', () => {
  it('converts cm and mm to meters', () => {
    expect(cm(80)).toBe(0.8);
    expect(mm(18)).toBe(0.018);
  });

  it('round-trips without floating point noise', () => {
    expect(toCm(cm(33.3))).toBe(33.3);
    expect(toMm(mm(19))).toBe(19);
    expect(toCm(0.1 + 0.2)).toBe(30);
    expect(fromUnit(120, 'cm')).toBe(1.2);
  });

  it('snaps to a grid step', () => {
    expect(snap(0.234, cm(5))).toBe(0.25);
    expect(snap(0.234, cm(1))).toBe(0.23);
    expect(snap(0.234, 0)).toBe(0.234);
  });

  it('formats for the French UI', () => {
    expect(formatLength(0.805)).toBe('80,5 cm');
    expect(formatLength(0.018, 'mm')).toBe('18 mm');
    expect(formatDimensions({ width: 2.2, depth: 0.92, height: 0.8 })).toBe('220 × 92 × 80 cm');
  });
});
