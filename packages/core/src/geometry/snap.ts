import type { Vec3 } from '@spacefit/core/scene';
import type { Meters } from '@spacefit/core/units';
import type { Bounds } from './bounds';

/**
 * Magnétisme entre pièces : cherche, sur chaque axe, la plus petite correction qui amène
 * une face (ou le centre) de la pièce déplacée sur une face (ou le centre) d'une autre.
 * Deux pièces ne s'aimantent sur un axe que si elles se font face sur les deux autres
 * (à `threshold` près), pour éviter les accroches à distance.
 *
 * @returns le décalage à ajouter à la position de la pièce déplacée (0 si rien à portée)
 */
export function snapToFaces(moving: Bounds, others: readonly Bounds[], threshold: Meters): Vec3 {
  const delta: [number, number, number] = [0, 0, 0];

  for (const axis of [0, 1, 2] as const) {
    let best = 0;
    let bestDistance = threshold;
    const [u, v] = ([0, 1, 2] as const).filter((a) => a !== axis) as [0 | 1 | 2, 0 | 1 | 2];
    const anchors = [moving.min[axis], moving.center[axis], moving.max[axis]];

    for (const other of others) {
      const overlaps = (a: 0 | 1 | 2) =>
        moving.min[a] <= other.max[a] + threshold && moving.max[a] >= other.min[a] - threshold;
      if (!overlaps(u) || !overlaps(v)) continue;

      for (const target of [other.min[axis], other.center[axis], other.max[axis]]) {
        for (const anchor of anchors) {
          const distance = Math.abs(target - anchor);
          if (distance <= bestDistance) {
            bestDistance = distance;
            best = target - anchor;
          }
        }
      }
    }
    delta[axis] = best;
  }
  return delta;
}

/** Décale une boîte englobante (sans la recalculer). */
export function translateBounds(bounds: Bounds, [dx, dy, dz]: Vec3): Bounds {
  return {
    min: [bounds.min[0] + dx, bounds.min[1] + dy, bounds.min[2] + dz],
    max: [bounds.max[0] + dx, bounds.max[1] + dy, bounds.max[2] + dz],
    center: [bounds.center[0] + dx, bounds.center[1] + dy, bounds.center[2] + dz],
    size: bounds.size,
  };
}
