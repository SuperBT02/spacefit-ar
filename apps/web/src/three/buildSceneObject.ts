import { Group, Mesh, type Object3D } from 'three';
import { assertNever } from '@spacefit/core/assertNever';
import { evaluateNode } from '@spacefit/core/csg';
import { getPrimitiveGeometry } from '@spacefit/core/geometry';
import { getNode, type AssetNode, type MaterialSpec, type NodeId, type SceneDocument, type SceneNode } from '@spacefit/core/scene';
import { getAssetModel } from './assets/assetModels';
import { getMaterial } from './materials/createMaterial';

const FALLBACK_MATERIAL: MaterialSpec = { preset: 'lacquer', color: '#c9c5bd' };
/** Pièce d'un fichier importé sans matière choisie : gris neutre, jamais une matière « d'origine ». */
export const NEUTRAL_PART_MATERIAL: MaterialSpec = { preset: 'lacquer', color: '#a3a9b2', roughness: 0.7 };

/**
 * Convertit un `SceneDocument` en graphe Three.js prêt à afficher, exporter ou capturer.
 * C'est l'unique chemin de rendu de l'application (catalogue, Studio, AR, vignettes).
 * Géométries et matières proviennent de caches partagés : rien à libérer côté appelant.
 * Chaque objet porte `userData.nodeId` pour la sélection dans le Studio.
 */
export function buildSceneObject(doc: SceneDocument): Group {
  const root = new Group();
  root.name = doc.name;
  for (const id of doc.rootIds) {
    const object = buildNode(doc, id);
    if (object) root.add(object);
  }
  return root;
}

/** Construit le sous-graphe d'un seul nœud (aperçu fantôme d'un opérande, par exemple). */
export function buildNodeObject(doc: SceneDocument, id: NodeId): Object3D | null {
  return buildNode(doc, id, true);
}

function buildNode(doc: SceneDocument, id: NodeId, force = false): Object3D | null {
  const node = getNode(doc, id);
  if (!node.visible && !force) return null;

  const object = createObject(doc, node);
  object.name = node.name;
  object.userData.nodeId = node.id;
  object.position.set(...node.transform.position);
  object.rotation.set(...node.transform.rotation, 'XYZ');
  object.scale.set(...node.transform.scale);
  return object;
}

function createObject(doc: SceneDocument, node: SceneNode): Object3D {
  switch (node.kind) {
    case 'primitive': {
      const mesh = new Mesh(
        getPrimitiveGeometry(node.shape),
        getMaterial(doc.materials[node.materialId] ?? FALLBACK_MATERIAL),
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    }
    case 'group':
      return groupOf(doc, node.childIds);
    case 'boolean':
    case 'shell':
      return buildEvaluatedMesh(doc, node);
    case 'asset':
      return buildAssetObject(doc, node);
    default:
      return assertNever(node);
  }
}

/**
 * Fichier importé. Son modèle vit dans un cache à part (`assets/assetModels`) : s'il est déjà
 * chargé, chaque pièce reçoit la matière choisie par l'artisan ; sinon on montre sa boîte
 * englobante, aux cotes exactes, le temps qu'il arrive. Aucune mise à l'échelle n'est appliquée.
 */
function buildAssetObject(doc: SceneDocument, node: AssetNode): Object3D {
  const model = getAssetModel(node.sha256);
  if (!model) {
    const placeholder = new Mesh(getPrimitiveGeometry({ type: 'box', ...node.size }), getMaterial(NEUTRAL_PART_MATERIAL));
    placeholder.castShadow = true;
    placeholder.receiveShadow = true;
    placeholder.userData.assetPending = true;
    return placeholder;
  }
  const group = new Group();
  const parts = new Group();
  // Le modèle est posé à y = 0 ; l'origine du nœud est le centre de sa boîte, comme une primitive.
  parts.position.y = -node.size.height / 2;
  for (const part of model.parts) {
    const materialId = node.partMaterials[part.id];
    const mesh = new Mesh(part.geometry, getMaterial((materialId && doc.materials[materialId]) || NEUTRAL_PART_MATERIAL));
    mesh.name = part.id;
    mesh.userData.partId = part.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parts.add(mesh);
  }
  group.add(parts);
  return group;
}

function groupOf(doc: SceneDocument, ids: readonly NodeId[]): Group {
  const group = new Group();
  for (const id of ids) {
    const child = buildNode(doc, id);
    if (child) group.add(child);
  }
  return group;
}

/** Maillage unique issu de l'évaluation CSG d'une opération (Couper, Vider, Fusion). */
function buildEvaluatedMesh(doc: SceneDocument, node: SceneNode): Object3D {
  try {
    const { geometry, materialIds } = evaluateNode(doc, node.id);
    const materials = materialIds.map((id) => getMaterial(doc.materials[id] ?? FALLBACK_MATERIAL));
    const [first = getMaterial(FALLBACK_MATERIAL)] = materials;
    const mesh = new Mesh(geometry, geometry.groups.length === 0 ? first : materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  } catch (error) {
    // Géométrie dégénérée (pièces coplanaires…) : on affiche les opérandes plutôt que rien.
    console.warn(`Opération « ${node.name} » impossible à calculer :`, error);
    return groupOf(doc, node.kind === 'boolean' ? [node.baseId] : node.kind === 'shell' ? [node.sourceId] : []);
  }
}
