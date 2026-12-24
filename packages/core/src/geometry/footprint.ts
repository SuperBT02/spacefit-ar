import type { Meters, Radians } from '@spacefit/core/units';

/**
 * Emprise au sol d'un objet posé : un rectangle centré en (`x`, `z`), tourné de `rotation`
 * autour de la verticale. Sert à détecter que deux meubles se chevauchent dans la pièce.
 */
export interface Footprint {
  x: Meters;
  z: Meters;
  width: Meters;
  depth: Meters;
  rotation: Radians;
}

type Point = readonly [x: number, z: number];

/** Les quatre coins de l'emprise, dans le repère du sol. */
export function footprintCorners({ x, z, width, depth, rotation }: Footprint): [Point, Point, Point, Point] {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const corner = (lx: number, lz: number): Point => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];
  const hw = width / 2;
  const hd = depth / 2;
  return [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
}

/** Intervalle occupé par un polygone, projeté sur un axe. */
function project(points: readonly Point[], axisX: number, axisZ: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [px, pz] of points) {
    const value = px * axisX + pz * axisZ;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}

/**
 * Profondeur de pénétration de deux emprises (m) : 0 si elles ne se touchent pas.
 * Théorème des axes séparateurs : deux rectangles sont disjoints s'il existe un axe,
 * parmi leurs quatre directions de côtés, sur lequel leurs projections ne se recouvrent pas.
 */
export function footprintOverlap(a: Footprint, b: Footprint): Meters {
  const cornersA = footprintCorners(a);
  const cornersB = footprintCorners(b);
  let penetration = Infinity;
  for (const rotation of [a.rotation, b.rotation]) {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    for (const [axisX, axisZ] of [[cos, -sin], [sin, cos]] as const) {
      const [minA, maxA] = project(cornersA, axisX, axisZ);
      const [minB, maxB] = project(cornersB, axisX, axisZ);
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return 0;
      penetration = Math.min(penetration, overlap);
    }
  }
  return penetration;
}

/** Un simple contact bord à bord (moins de 5 mm) n'est pas un chevauchement. */
export const OVERLAP_TOLERANCE: Meters = 0.005;

export function footprintsCollide(a: Footprint, b: Footprint): boolean {
  return footprintOverlap(a, b) > OVERLAP_TOLERANCE;
}

/** Le point (`x`, `z`) du sol est-il dans l'emprise ? */
export function footprintContains(footprint: Footprint, x: Meters, z: Meters): boolean {
  const cos = Math.cos(footprint.rotation);
  const sin = Math.sin(footprint.rotation);
  const dx = x - footprint.x;
  const dz = z - footprint.z;
  // Passage dans le repère de l'objet : rotation inverse.
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) <= footprint.width / 2 && Math.abs(lz) <= footprint.depth / 2;
}
