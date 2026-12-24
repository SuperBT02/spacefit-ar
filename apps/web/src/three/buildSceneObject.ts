import { Group, Mesh, type Object3D } from 'three';
import { assertNever } from '@spacefit/core/assertNever';
import { evaluateNode } from '@spacefit/core/csg';
import { getPrimitiveGeometry } from '@spacefit/core/geometry';
import { getNode, type MaterialSpec, type NodeId, type SceneDocument, type SceneNode } from '@spacefit/core/scene';
import { getMaterial } from './materials/createMaterial';

const FALLBACK_MATERIAL: MaterialSpec = { preset: 'lacquer', color: '#c9c5bd' };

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
    default:
      return assertNever(node);
  }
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
