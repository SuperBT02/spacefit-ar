import { Color, MeshPhysicalMaterial, type MeshStandardMaterial } from 'three';
import { materialKey, resolveMaterial, type MaterialSpec, type ResolvedMaterial, type SceneDocument } from '@spacefit/core/scene';
import { disposeLibraryTextures, getLibraryTextures, libraryTexturesReady } from './libraryTextures';
import { getPresetTextures } from './proceduralTextures';

const materialCache = new Map<string, MeshStandardMaterial>();
const WHITE = new Color('#ffffff');

/** Vide le cache (changement de qualité des textures) : les scènes doivent être reconstruites. */
export function clearMaterialCache(): void {
  for (const material of materialCache.values()) {
    material.map?.dispose();
    material.bumpMap?.dispose();
    material.dispose();
  }
  materialCache.clear();
  disposeLibraryTextures();
}

/**
 * Matière Three.js d'un `MaterialSpec`. Les instances sont mises en cache et PARTAGÉES
 * entre toutes les scènes : ne jamais appeler `dispose()` dessus depuis un composant.
 */
export function getMaterial(spec: MaterialSpec): MeshStandardMaterial {
  const key = materialKey(spec);
  const cached = materialCache.get(key);
  if (cached) return cached;

  const resolved = resolveMaterial(spec);
  if (resolved.source) {
    const created = createLibraryMaterial(resolved);
    materialCache.set(key, created);
    return created;
  }
  const textures = getPresetTextures(resolved.preset);
  const translucent = resolved.opacity < 1;

  const material = new MeshPhysicalMaterial({
    name: resolved.label,
    color: resolved.color,
    roughness: resolved.roughness,
    metalness: resolved.metalness,
    transparent: translucent,
    opacity: resolved.opacity,
    depthWrite: !translucent,
    envMapIntensity: translucent ? 1.6 : 1,
  });

  // Réponses lumineuses propres à chaque famille de matière.
  if (resolved.family === 'Textile') {
    // Velouté des fibres : reflet rasant clair, typique du bouclé et du lin.
    material.sheen = 0.35;
    material.sheenRoughness = 0.55;
    material.sheenColor.set(resolved.color).lerp(WHITE, 0.2);
  } else if (resolved.family === 'Laque' || resolved.preset === 'marble') {
    // Couche de vernis : reflets nets par-dessus la couleur.
    material.clearcoat = resolved.preset === 'marble' ? 0.8 : 0.45;
    material.clearcoatRoughness = resolved.preset === 'marble' ? 0.08 : 0.3;
  } else if (resolved.family === 'Verre') {
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.03;
  }

  if (textures) {
    // UV en mètres (voir core/geometry) → `repeat` = nombre de motifs par mètre.
    const repeat = 1 / resolved.textureScale;
    // Un clone partage l'image source (un seul envoi GPU) mais doit être marqué à jour.
    // Les textiles ne prennent que le relief : un motif de couleur à cette échelle
    // donnerait un moucheté artificiel, alors que le tissage se lit par la lumière.
    if (resolved.family !== 'Textile') {
      material.map = textures.map.clone();
      material.map.needsUpdate = true;
      material.map.repeat.set(repeat, repeat);
    }
    if (resolved.bump > 0) {
      material.bumpMap = textures.bumpMap.clone();
      material.bumpMap.needsUpdate = true;
      material.bumpMap.repeat.set(repeat, repeat);
      material.bumpScale = resolved.bump;
    }
    if (resolved.family === 'Bois' || resolved.preset === 'concrete') {
      // Les veines sombres sont aussi plus mates : la surface accroche la lumière inégalement.
      material.roughnessMap = material.bumpMap ?? material.map;
      material.roughness = Math.min(1, resolved.roughness * 1.25);
    }
  }

  materialCache.set(key, material);
  return material;
}

/**
 * Matière de la bibliothèque : couleur, normales et rugosité viennent de trois cartes
 * partagées. Une matière teintable multiplie sa carte (nuances autour du blanc) par la teinte ;
 * un bois ne reçoit une couleur que si le document lui pose une teinte.
 */
function createLibraryMaterial(resolved: ResolvedMaterial): MeshStandardMaterial {
  const textures = getLibraryTextures(resolved);
  const translucent = resolved.opacity < 1;
  const tinted = resolved.tintable || !textures;
  const finish = resolved.finish;

  const material = new MeshPhysicalMaterial({
    name: resolved.label,
    color: tinted ? resolved.color : (resolved.tint ?? '#ffffff'),
    // Avec une carte de rugosité, cette valeur la multiplie : c'est là qu'agit la finition.
    roughness: textures ? (finish?.roughnessScale ?? 1) : resolved.roughness,
    metalness: resolved.metalness,
    transparent: translucent,
    opacity: resolved.opacity,
    depthWrite: !translucent,
    envMapIntensity: translucent ? 1.6 : 1,
    clearcoat: finish?.clearcoat ?? resolved.clearcoat ?? 0,
    clearcoatRoughness: finish?.clearcoatRoughness ?? resolved.clearcoatRoughness ?? 0,
  });
  if (textures) {
    material.map = textures.map;
    material.roughnessMap = textures.roughnessMap;
    if (resolved.source === 'scan' || (resolved.relief ?? 0) > 0) material.normalMap = textures.normalMap;
  }
  if (resolved.sheen) {
    material.sheen = resolved.sheen;
    material.sheenRoughness = resolved.sheenRoughness ?? 0.5;
    material.sheenColor.set(resolved.color).lerp(WHITE, 0.15);
  }
  if (resolved.anisotropy) {
    // Reflet étiré en travers du brossage (le fil court le long de U).
    material.anisotropy = resolved.anisotropy;
    material.anisotropyRotation = Math.PI / 2;
  }
  return material;
}

/**
 * Prépare les matières d'un document et attend ses textures scannées. À appeler avant un
 * rendu qui n'a lieu qu'une fois (vignette, export AR, capture) : sans cela, un marbre
 * sortirait uni.
 */
export async function ensureMaterialTextures(doc: SceneDocument): Promise<void> {
  for (const spec of Object.values(doc.materials)) getMaterial(spec);
  await libraryTexturesReady();
}
