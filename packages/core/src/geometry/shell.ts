import { Matrix4 } from 'three';
import type { BoxFace, Vec3 } from '@spacefit/core/scene';
import type { Meters } from '@spacefit/core/units';

const FACE_AXIS: Record<BoxFace, { axis: 0 | 1 | 2; side: 'lo' | 'hi' }> = {
  left: { axis: 0, side: 'lo' },
  right: { axis: 0, side: 'hi' },
  bottom: { axis: 1, side: 'lo' },
  top: { axis: 1, side: 'hi' },
  back: { axis: 2, side: 'lo' },
  front: { axis: 2, side: 'hi' },
};

/** Cavité minimale conservée quand l'épaisseur demandée dépasse la pièce (1 mm). */
const MIN_CAVITY = 0.001;
/** Dépassement de la cavité au-delà d'une face ouverte, pour une ouverture franche. */
const OPEN_OVERSHOOT = 0.01;

/**
 * Transformation affine qui envoie un volume (de boîte englobante `[lo, hi]`) sur sa
 * cavité intérieure : rétréci de `wall` sur chaque face, ou prolongé au-delà des faces
 * ouvertes. Appliquée à une copie du volume, elle donne la forme à soustraire pour
 * l'évider — une paroi d'épaisseur constante, y compris pour un cylindre.
 */
export function shellCavityMatrix(lo: Vec3, hi: Vec3, wall: Meters, openFaces: readonly BoxFace[]): Matrix4 {
  const open = new Set(openFaces.map((face) => `${FACE_AXIS[face].axis}${FACE_AXIS[face].side}`));
  const scale: [number, number, number] = [1, 1, 1];
  const offset: [number, number, number] = [0, 0, 0];
  for (const axis of [0, 1, 2] as const) {
    const size = hi[axis] - lo[axis];
    if (size <= 0) continue;
    const thickness = Math.min(wall, size / 2 - MIN_CAVITY / 2);
    const innerLo = open.has(`${axis}lo`) ? lo[axis] - OPEN_OVERSHOOT : lo[axis] + thickness;
    const innerHi = open.has(`${axis}hi`) ? hi[axis] + OPEN_OVERSHOOT : hi[axis] - thickness;
    scale[axis] = (innerHi - innerLo) / size;
    offset[axis] = innerLo - lo[axis] * scale[axis];
  }
  return new Matrix4().makeScale(...scale).setPosition(...offset);
}
