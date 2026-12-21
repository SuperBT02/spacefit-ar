import { DirectionalLight, HemisphereLight, Mesh, PlaneGeometry, ShadowMaterial, type Object3D } from 'three';

import { AMBIANCES, type AmbianceId } from './ambiances';

export { AMBIANCE_LIST, AMBIANCES, type Ambiance, type AmbianceId } from './ambiances';

export interface StudioLightingOptions {
  ambiance?: AmbianceId;
  /** `false` : aucune ombre portée (mode Éco). */
  shadows?: boolean;
  shadowMapSize?: number;
}

export interface StudioLighting {
  objects: Object3D[];
  /** Intensité des reflets d'environnement à appliquer à la scène. */
  environmentIntensity: number;
  dispose: () => void;
}

/**
 * Éclairage à trois sources + sol « attrape-ombres » transparent.
 * `radius` = rayon de la sphère englobante de l'objet (mètres) : la zone d'ombre et la
 * position des lumières s'y adaptent, d'un fauteuil à une armoire.
 */
export function createStudioLighting(radius: number, options: StudioLightingOptions = {}): StudioLighting {
  const { ambiance = 'studio', shadows = true, shadowMapSize = 2048 } = options;
  const preset = AMBIANCES[ambiance];
  const reach = Math.max(radius, 0.5);

  const key = new DirectionalLight(preset.key.color, preset.key.intensity);
  key.position.set(...preset.key.direction).multiplyScalar(reach);
  key.castShadow = shadows;
  if (shadows) {
    key.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    key.shadow.camera.left = -reach * 1.8;
    key.shadow.camera.right = reach * 1.8;
    key.shadow.camera.top = reach * 1.8;
    key.shadow.camera.bottom = -reach * 1.8;
    key.shadow.camera.near = 0.05;
    key.shadow.camera.far = reach * 10;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 5;
  }

  const fill = new DirectionalLight(preset.fill.color, preset.fill.intensity);
  fill.position.set(-reach * 2.4, reach * 1.4, reach * 1.2);

  const sky = new HemisphereLight(preset.sky.color, preset.sky.ground, preset.sky.intensity);
  const objects: Object3D[] = [key, fill, sky];

  let disposeFloor = () => {};
  if (shadows) {
    const floorGeometry = new PlaneGeometry(reach * 14, reach * 14);
    const floorMaterial = new ShadowMaterial({ opacity: preset.shadowOpacity });
    const floor = new Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'Sol (ombres)';
    // Le sol ne doit jamais intercepter la sélection des pièces.
    floor.raycast = () => {};
    objects.push(floor);
    disposeFloor = () => {
      floorGeometry.dispose();
      floorMaterial.dispose();
    };
  }

  return {
    objects,
    environmentIntensity: preset.environment,
    dispose: () => {
      key.shadow.map?.dispose();
      disposeFloor();
    },
  };
}
