import { clearCsgCache } from '@spacefit/core/csg';
import { setRadialSegments } from '@spacefit/core/geometry';
import { clearMaterialCache } from './materials/createMaterial';
import { setTextureSize } from './materials/proceduralTextures';
import type { QualityProfile } from './quality';

let applied = '';

/**
 * Applique le niveau de détail aux générateurs (textures, facettes). Si quelque chose
 * change, les caches sont vidés et `true` est renvoyé : les scènes doivent se reconstruire.
 */
export function applyRenderDetail(profile: QualityProfile): boolean {
  const signature = `${profile.textureSize}|${profile.radialSegments}`;
  if (signature === applied) return false;
  const first = applied === '';
  applied = signature;
  const texturesChanged = setTextureSize(profile.textureSize);
  const geometryChanged = setRadialSegments(profile.radialSegments);
  if (texturesChanged) clearMaterialCache();
  if (geometryChanged) clearCsgCache();
  return !first && (texturesChanged || geometryChanged);
}
