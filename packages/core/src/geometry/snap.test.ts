import { describe, expect, it } from 'vitest';
import type { Bounds } from './bounds';
import { convexHull, projectPoint, unprojectDelta } from './outline';
import { snapToFaces } from './snap';

const box = (x0: number, x1: number, y0 = 0, y1 = 0.5, z0 = 0, z1 = 0.4): Bounds => ({
  min: [x0, y0, z0],
  max: [x1, y1, z1],
  center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  size: { width: x1 - x0, height: y1 - y0, depth: z1 - z0 },
});

describe('snapToFaces', () => {
  it('colle une pièce à 1 cm d’une autre, bord à bord', () => {
    const [dx] = snapToFaces(box(0.61, 1.01), [box(0, 0.6)], 0.02);
    expect(dx).toBeCloseTo(-0.01);
  });

  it('ne fait rien hors de portée', () => {
    expect(snapToFaces(box(0.7, 1.1), [box(0, 0.6)], 0.02)).toEqual([0, 0, 0]);
  });

  it('ignore une pièce qui ne lui fait pas face', () => {
    expect(snapToFaces(box(0.61, 1.01, 0, 0.5, 3, 3.4), [box(0, 0.6)], 0.02)[0]).toBe(0);
  });

  it('aligne aussi les centres', () => {
    const [dx] = snapToFaces(box(0.105, 0.505), [box(0, 0.6)], 0.02);
    expect(dx).toBeCloseTo(-0.005);
  });
});

describe('blueprint', () => {
  it('projette et déprojette de façon cohérente', () => {
    for (const view of ['top', 'front', 'side'] as const) {
      const [du, dv] = [0.3, -0.2];
      const [x, y, z] = unprojectDelta(view, du, dv);
      expect(projectPoint(view, x, y, z)).toEqual([du, dv]);
    }
  });

  it('calcule l’enveloppe convexe en ignorant les points intérieurs', () => {
    const hull = convexHull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5], [0.5, 0]]);
    expect(hull).toHaveLength(4);
  });
});
