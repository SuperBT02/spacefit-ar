import type { Placement as FullPlacement } from '@/features/ar/arStore';

/** Seules la position au sol et l'orientation comptent pour le point de vue. */
type Placement = Pick<FullPlacement, 'x' | 'z' | 'rotation'>;

/** Les quatre points de vue du guide de capture, en azimut autour de l'objet (degrés). */
export const CAPTURE_ANGLES = [
  { id: 'front', label: 'Face', azimuth: 0 },
  { id: 'left', label: '3/4 gauche', azimuth: -45 },
  { id: 'right', label: '3/4 droit', azimuth: 45 },
  { id: 'profile', label: 'Profil', azimuth: 90 },
] as const;

export type CaptureAngleId = (typeof CAPTURE_ANGLES)[number]['id'];

/** Écart toléré (degrés) pour valider un point de vue. */
export const ANGLE_TOLERANCE = 12;

const normalize = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

/**
 * Azimut de la caméra autour de l'objet, en degrés : 0 = la caméra fait face à l'avant
 * de l'objet, positif = elle voit son côté droit. En mode caméra, l'observateur est à
 * l'origine ; on tourne donc l'objet (ou on se déplace) pour changer d'angle.
 */
export function viewAzimuth(placement: Placement, viewer: { x: number; z: number } = { x: 0, z: 0 }): number {
  const towardViewer = Math.atan2(viewer.x - placement.x, viewer.z - placement.z);
  return normalize(((towardViewer - placement.rotation) * 180) / Math.PI);
}

/** Écart signé (degrés) entre le point de vue courant et la cible. */
export function angleError(current: number, target: number): number {
  return normalize(target - current);
}

/** Rotation de l'objet (rad) qui présente l'azimut voulu à un observateur donné. */
export function rotationForAzimuth(placement: Placement, azimuth: number, viewer: { x: number; z: number } = { x: 0, z: 0 }): number {
  return Math.atan2(viewer.x - placement.x, viewer.z - placement.z) - (azimuth * Math.PI) / 180;
}
