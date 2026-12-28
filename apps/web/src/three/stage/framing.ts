import { Vector3, type PerspectiveCamera } from 'three';
import type { Bounds } from '@spacefit/core/geometry';

/** Angles de prise de vue standards, exprimés en azimut autour de l'objet (degrés). */
export const VIEW_ANGLES = {
  front: 0,
  threeQuarterRight: 35,
  threeQuarterLeft: -35,
  profile: 90,
} as const;

export function boundsRadius(bounds: Bounds): number {
  const { width, depth, height } = bounds.size;
  return Math.hypot(width, depth, height) / 2;
}

/**
 * Place la caméra pour cadrer entièrement l'objet, quel que soit le ratio de la vue.
 * @param azimuthDeg angle horizontal (0 = face, positif = vers la droite de l'objet)
 * @param elevationDeg angle au-dessus de l'horizon
 * @returns le point visé (centre de l'objet)
 */
export function frameBounds(
  camera: PerspectiveCamera,
  bounds: Bounds,
  azimuthDeg: number = VIEW_ANGLES.threeQuarterRight,
  elevationDeg = 18,
  margin = 1.12,
): Vector3 {
  const target = new Vector3(...bounds.center);
  const radius = boundsRadius(bounds);
  const verticalFov = (camera.fov * Math.PI) / 180;
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
  const distance = (radius * margin) / Math.sin(Math.min(verticalFov, horizontalFov) / 2);

  const azimuth = (azimuthDeg * Math.PI) / 180;
  const elevation = (elevationDeg * Math.PI) / 180;
  camera.position.set(
    target.x + distance * Math.sin(azimuth) * Math.cos(elevation),
    target.y + distance * Math.sin(elevation),
    target.z + distance * Math.cos(azimuth) * Math.cos(elevation),
  );
  camera.near = Math.max(distance / 100, 0.01);
  camera.far = distance * 20;
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  return target;
}
