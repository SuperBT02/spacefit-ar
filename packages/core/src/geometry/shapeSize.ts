import { assertNever } from '@spacefit/core/assertNever';
import type { PrimitiveShape } from '@spacefit/core/scene';
import type { Dimensions } from '@spacefit/core/units';

/** Encombrement local (non transformé) d'une primitive, centrée sur son origine. */
export function shapeSize(shape: PrimitiveShape): Dimensions {
  switch (shape.type) {
    case 'box':
      return { width: shape.width, depth: shape.depth, height: shape.height };
    case 'panel':
      return { width: shape.width, depth: shape.depth, height: shape.thickness };
    case 'cylinder': {
      const diameter = 2 * Math.max(shape.radius, shape.radiusTop ?? shape.radius);
      return { width: diameter, depth: diameter, height: shape.height };
    }
    case 'sphere':
      return { width: 2 * shape.radius, depth: 2 * shape.radius, height: 2 * shape.radius };
    case 'tube':
      return { width: shape.outer, depth: shape.outer, height: shape.length };
    default:
      return assertNever(shape);
  }
}

/** Clé stable d'une forme, pour partager les géométries identiques. */
export function shapeKey(shape: PrimitiveShape): string {
  return JSON.stringify(shape);
}
