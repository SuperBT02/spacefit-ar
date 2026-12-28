import { BufferGeometry, MeshBasicMaterial, type Material, type Matrix4 } from 'three';
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg';
import { assertNever } from '@spacefit/core/assertNever';
import { getPrimitiveGeometry, shellCavityMatrix, transformToMatrix } from '@spacefit/core/geometry';
import {
  getNode,
  type BooleanOp,
  type MaterialId,
  type NodeId,
  type SceneDocument,
  type ShellNode,
} from '@spacefit/core/scene';

/**
 * Évaluation CSG : transforme un sous-arbre du document (primitives, groupes, opérations
 * booléennes, évidements) en UNE géométrie, exprimée dans le repère local du nœud
 * (sa propre transformation n'est pas appliquée). `materialIds[i]` est la matière du
 * groupe de géométrie d'indice `i` ; sans groupes, la géométrie n'a qu'une matière.
 */
export interface EvaluatedGeometry {
  geometry: BufferGeometry;
  materialIds: MaterialId[];
}

const OPERATIONS: Record<BooleanOp, number> = {
  union: ADDITION,
  subtract: SUBTRACTION,
  intersect: INTERSECTION,
};

const evaluator = new Evaluator();
evaluator.useGroups = true;
evaluator.attributes = ['position', 'normal', 'uv'];

/** Matières factices : elles ne servent qu'à suivre les `MaterialId` à travers le CSG. */
const tokens = new Map<MaterialId, Material>();
function token(id: MaterialId): Material {
  let material = tokens.get(id);
  if (!material) {
    material = new MeshBasicMaterial({ name: id });
    tokens.set(id, material);
  }
  return material;
}

/**
 * Opérande prêt pour le CSG. La géométrie est d'abord amenée dans le repère de
 * l'opération (`matrix` appliquée aux sommets) : three-bvh-csg exprime son résultat dans
 * le repère de l'opérande A, qui doit donc être l'identité pour rester dans le nôtre.
 */
function toBrush(evaluated: EvaluatedGeometry, matrix: Matrix4): Brush {
  const materials = evaluated.materialIds.map(token);
  const single = evaluated.geometry.groups.length === 0;
  const geometry = evaluated.geometry.clone().applyMatrix4(matrix);
  const brush = new Brush(geometry, single ? materials[0] : materials);
  brush.updateMatrixWorld(true);
  return brush;
}

function fromBrush(brush: Brush): EvaluatedGeometry {
  const materials = Array.isArray(brush.material) ? brush.material : [brush.material];
  return { geometry: brush.geometry, materialIds: materials.map((material) => material.name as MaterialId) };
}

function operate(a: Brush, b: Brush, op: BooleanOp): Brush {
  return evaluator.evaluate(a, b, OPERATIONS[op]);
}

const EMPTY: EvaluatedGeometry = { geometry: new BufferGeometry(), materialIds: [] };

/* ── Cache par contenu de sous-arbre ──────────────────────────────────────────────────── */

const CACHE_LIMIT = 64;
const cache = new Map<string, EvaluatedGeometry>();

/**
 * Empreinte d'un sous-arbre : tout ce qui influence sa géométrie (formes, opérations,
 * transformations des opérandes), mais ni son nom ni sa propre transformation. Modifier
 * une pièce n'invalide donc que les opérations qui la contiennent.
 */
export function subtreeKey(doc: SceneDocument, id: NodeId): string {
  const node = getNode(doc, id);
  const child = (childId: NodeId) => {
    const t = getNode(doc, childId).transform;
    return `${subtreeKey(doc, childId)}@${t.position.join(',')}|${t.rotation.join(',')}|${t.scale.join(',')}`;
  };
  switch (node.kind) {
    case 'primitive':
      return `P(${JSON.stringify(node.shape)}#${node.materialId})`;
    case 'group':
      return `G(${node.childIds.map(child).join(';')})`;
    case 'boolean':
      return `B:${node.op}(${[node.baseId, ...node.toolIds].map(child).join(';')})`;
    case 'shell':
      return `S:${node.wall}:${[...node.openFaces].sort().join('')}(${child(node.sourceId)})`;
    case 'asset':
      return `A(${node.sha256}:${node.size.width},${node.size.depth},${node.size.height})`;
    default:
      return assertNever(node);
  }
}

export function clearCsgCache(): void {
  for (const entry of cache.values()) entry.geometry.dispose();
  cache.clear();
}

/** Géométrie d'un nœud, opérations CSG appliquées (résultat mis en cache). */
export function evaluateNode(doc: SceneDocument, id: NodeId): EvaluatedGeometry {
  const node = getNode(doc, id);
  if (node.kind === 'primitive') {
    return { geometry: getPrimitiveGeometry(node.shape), materialIds: [node.materialId] };
  }
  // Fichier importé : le cœur n'en connaît que la boîte englobante (le modèle vit hors du document).
  if (node.kind === 'asset') {
    return { geometry: getPrimitiveGeometry({ type: 'box', ...node.size }), materialIds: [] };
  }

  const key = subtreeKey(doc, id);
  const cached = cache.get(key);
  if (cached) {
    // Rafraîchit sa position dans l'ordre d'éviction (LRU).
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  const operand = (childId: NodeId) =>
    toBrush(evaluateNode(doc, childId), transformToMatrix(getNode(doc, childId).transform));

  let result: EvaluatedGeometry;
  switch (node.kind) {
    case 'group': {
      const [first, ...rest] = node.childIds;
      if (!first) {
        result = EMPTY;
        break;
      }
      // Un groupe utilisé comme opérande est soudé en un seul solide, dans son repère.
      let brush = operand(first);
      for (const childId of rest) brush = operate(brush, operand(childId), 'union');
      result = fromBrush(brush);
      break;
    }
    case 'boolean': {
      let brush = operand(node.baseId);
      for (const toolId of node.toolIds) brush = operate(brush, operand(toolId), node.op);
      result = fromBrush(brush);
      break;
    }
    case 'shell':
      result = evaluateShell(doc, node);
      break;
    default:
      return assertNever(node);
  }

  result.geometry.computeBoundingBox();
  result.geometry.computeBoundingSphere();
  cache.set(key, result);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.get(oldest)?.geometry.dispose();
      cache.delete(oldest);
    }
  }
  return result;
}

/* ── Vider ────────────────────────────────────────────────────────────────────────────── */

/**
 * Évidement : on soustrait à la source une copie d'elle-même, rétrécie de l'épaisseur de
 * paroi sur chaque face (ou prolongée au-delà des faces ouvertes). La copie épouse la
 * forme d'origine, donc un cylindre garde une paroi d'épaisseur constante.
 */
function evaluateShell(doc: SceneDocument, node: ShellNode): EvaluatedGeometry {
  const sourceNode = getNode(doc, node.sourceId);
  const source = evaluateNode(doc, node.sourceId);
  const outer = source.geometry;
  if (!outer.boundingBox) outer.computeBoundingBox();
  const box = outer.boundingBox;
  if (!box || box.isEmpty()) return source;

  const cavity = shellCavityMatrix(box.min.toArray(), box.max.toArray(), node.wall, node.openFaces);
  const sourceMatrix = transformToMatrix(sourceNode.transform);
  const cavityMatrix = sourceMatrix.clone().multiply(cavity);
  return fromBrush(operate(toBrush(source, sourceMatrix), toBrush(source, cavityMatrix), 'subtract'));
}
