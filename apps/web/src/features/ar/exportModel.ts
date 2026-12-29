import { BufferAttribute, BufferGeometry, Group, Mesh, type Material, type Object3D } from 'three';
import { computeExactBounds } from '@spacefit/core/csg';
import type { SceneDocument } from '@spacefit/core/scene';
import { ensureAssetModels } from '@/three/assets/useAssetModels';
import { buildSceneObject } from '@/three/buildSceneObject';
import { ensureMaterialTextures } from '@/three/materials/createMaterial';

export type ModelFormat = 'usdz' | 'glb';

/**
 * Prépare un document pour l'export : objet posé au sol et centré, et maillages à
 * plusieurs matières (issus du CSG) éclatés en un maillage par matière — le format USDZ
 * n'accepte qu'une matière par maillage.
 */
function buildExportObject(doc: SceneDocument): Group {
  const root = buildSceneObject(doc);
  const bounds = computeExactBounds(doc);
  root.position.set(-bounds.center[0], -bounds.min[1], -bounds.center[2]);

  const multi: Mesh[] = [];
  root.traverse((object: Object3D) => {
    if (object instanceof Mesh && Array.isArray(object.material)) multi.push(object);
  });
  for (const mesh of multi) {
    const materials = mesh.material as Material[];
    const source = mesh.geometry as BufferGeometry;
    const parts = new Group();
    parts.name = mesh.name;
    parts.position.copy(mesh.position);
    parts.quaternion.copy(mesh.quaternion);
    parts.scale.copy(mesh.scale);
    for (const group of source.groups) {
      const material = materials[group.materialIndex ?? 0];
      if (!material) continue;
      const geometry = new BufferGeometry();
      const index = source.getIndex();
      if (index) {
        for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
        geometry.setIndex(Array.from(index.array.slice(group.start, group.start + group.count)));
      } else {
        // Géométrie non indexée : on découpe chaque attribut sur la plage du groupe.
        for (const [name, attribute] of Object.entries(source.attributes)) {
          const { itemSize } = attribute;
          const values = (attribute.array as Float32Array).slice(group.start * itemSize, (group.start + group.count) * itemSize);
          geometry.setAttribute(name, new BufferAttribute(values, itemSize, attribute.normalized));
        }
      }
      parts.add(new Mesh(geometry, material));
    }
    mesh.parent?.add(parts);
    mesh.removeFromParent();
  }

  const wrapper = new Group();
  wrapper.name = doc.name;
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/** Exporte un document en `.usdz` (AR Quick Look sur iPhone) ou `.glb` (Android, 3D générique). */
export async function exportModel(doc: SceneDocument, format: ModelFormat): Promise<Blob> {
  // Un fichier importé part avec son vrai modèle et les matières choisies, pas sa boîte englobante.
  await ensureAssetModels(doc);
  // Une texture scannée doit être arrivée avant l'export, sinon le fichier part sans elle.
  await ensureMaterialTextures(doc);
  const object = buildExportObject(doc);
  if (format === 'usdz') {
    const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js');
    const data = await new USDZExporter().parseAsync(object);
    return new Blob([data as BlobPart], { type: 'model/vnd.usdz+zip' });
  }
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const data = (await new GLTFExporter().parseAsync(object, { binary: true })) as ArrayBuffer;
  return new Blob([data], { type: 'model/gltf-binary' });
}

const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'objet';

/** Télécharge le modèle exporté. */
export async function downloadModel(doc: SceneDocument, format: ModelFormat): Promise<void> {
  const url = URL.createObjectURL(await exportModel(doc, format));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug(doc.name)}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Bandeau affiché en bas de la visionneuse : nom de l'objet et ses cotes réelles. */
export interface QuickLookBanner {
  title: string;
  subtitle: string;
}

/**
 * Options d'AR Quick Look, passées dans le fragment de l'URL :
 * - `allowsContentScaling=0` INTERDIT le pincement qui agrandit l'objet — sans lui, la
 *   règle de l'échelle réelle 1:1 ne tient pas sur iPhone ;
 * - le bandeau rappelle ce que l'on regarde et ses dimensions.
 */
export function quickLookFragment(banner?: QuickLookBanner): string {
  const options = new URLSearchParams({ allowsContentScaling: '0' });
  if (banner) {
    options.set('checkoutTitle', banner.title);
    options.set('checkoutSubtitle', banner.subtitle);
    options.set('callToAction', 'Retour à SpaceFit');
  }
  // `URLSearchParams` encode les espaces en « + », que Quick Look afficherait tels quels.
  return options.toString().replace(/\+/g, '%20');
}

/**
 * Ouvre AR Quick Look (iPhone / iPad) : Safari reconnaît un lien `rel="ar"` contenant une
 * image et lance la visionneuse native, qui ancre l'objet au sol à l'échelle réelle.
 */
export async function openQuickLook(doc: SceneDocument, banner?: QuickLookBanner): Promise<void> {
  const url = URL.createObjectURL(await exportModel(doc, 'usdz'));
  const link = document.createElement('a');
  link.rel = 'ar';
  link.href = `${url}#${quickLookFragment(banner)}`;
  link.download = `${slug(doc.name)}.usdz`;
  link.append(document.createElement('img'));
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}
