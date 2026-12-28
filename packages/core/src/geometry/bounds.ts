import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { getChildIds, getNode, type NodeId, type SceneDocument, type Transform, type Vec3 } from '@spacefit/core/scene';
import { round, type Dimensions } from '@spacefit/core/units';
import { shapeSize } from './shapeSize';

export interface Bounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  /** Dimensions hors-tout : L = X, P = Z, H = Y (mètres). */
  size: Dimensions;
}

export const EMPTY_BOUNDS: Bounds = {
  min: [0, 0, 0],
  max: [0, 0, 0],
  center: [0, 0, 0],
  size: { width: 0, depth: 0, height: 0 },
};

export function transformToMatrix(transform: Transform, target = new Matrix4()): Matrix4 {
  const [px, py, pz] = transform.position;
  const [rx, ry, rz] = transform.rotation;
  const [sx, sy, sz] = transform.scale;
  return target.compose(
    new Vector3(px, py, pz),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'XYZ')),
    new Vector3(sx, sy, sz),
  );
}

/** Décompose une matrice en `Transform` (rotation d'Euler XYZ), arrondi au micron. */
export function matrixToTransform(matrix: Matrix4): Transform {
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  matrix.decompose(position, quaternion, scale);
  const euler = new Euler().setFromQuaternion(quaternion, 'XYZ');
  const r = (value: number) => round(value, 6);
  return {
    position: [r(position.x), r(position.y), r(position.z)],
    rotation: [r(euler.x), r(euler.y), r(euler.z)],
    scale: [r(scale.x), r(scale.y), r(scale.z)],
  };
}

/** Matrice monde du PARENT d'un nœud (identité pour un nœud racine). */
export function getParentWorldMatrix(doc: SceneDocument, id: NodeId): Matrix4 {
  const chain: Transform[] = [];
  let parentId = getNode(doc, id).parentId;
  while (parentId) {
    const parent = getNode(doc, parentId);
    chain.push(parent.transform);
    parentId = parent.parentId;
  }
  const world = new Matrix4();
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const transform = chain[i];
    if (transform) world.multiply(transformToMatrix(transform));
  }
  return world;
}

/** Matrice monde d'un nœud (transformations de tous ses ancêtres comprises). */
export function getWorldMatrix(doc: SceneDocument, id: NodeId): Matrix4 {
  return getParentWorldMatrix(doc, id).multiply(transformToMatrix(getNode(doc, id).transform));
}

/** Accumulateur de boîte englobante alignée sur les axes. */
export class BoundsBuilder {
  private readonly min = new Vector3(Infinity, Infinity, Infinity);
  private readonly max = new Vector3(-Infinity, -Infinity, -Infinity);
  private readonly corner = new Vector3();

  /** Ajoute une boîte locale `[lo, hi]` transformée par `matrix`. */
  addBox(lo: Vec3, hi: Vec3, matrix: Matrix4): void {
    for (const x of [lo[0], hi[0]]) {
      for (const y of [lo[1], hi[1]]) {
        for (const z of [lo[2], hi[2]]) {
          this.corner.set(x, y, z).applyMatrix4(matrix);
          this.min.min(this.corner);
          this.max.max(this.corner);
        }
      }
    }
  }

  build(): Bounds {
    const { min, max } = this;
    if (!Number.isFinite(min.x)) return EMPTY_BOUNDS;
    const r = (value: number) => round(value, 6);
    return {
      min: [r(min.x), r(min.y), r(min.z)],
      max: [r(max.x), r(max.y), r(max.z)],
      center: [r((min.x + max.x) / 2), r((min.y + max.y) / 2), r((min.z + max.z) / 2)],
      size: { width: r(max.x - min.x), depth: r(max.z - min.z), height: r(max.y - min.y) },
    };
  }
}

/**
 * Boîte englobante (repère monde) des nœuds `from` — par défaut le document entier —
 * calculée analytiquement depuis l'arbre, sans maillage. Les opérandes « outil » d'une
 * opération booléenne n'agrandissent pas l'objet, sauf pour une union. Pour une boîte
 * exacte après découpe, voir `computeExactBounds` (core/csg).
 */
export function computeBounds(doc: SceneDocument, from: readonly NodeId[] = doc.rootIds): Bounds {
  const builder = new BoundsBuilder();

  const visit = (id: NodeId, parentMatrix: Matrix4): void => {
    const node = getNode(doc, id);
    if (!node.visible) return;
    const world = transformToMatrix(node.transform).premultiply(parentMatrix);

    if (node.kind === 'primitive' || node.kind === 'asset') {
      // Un fichier importé compte pour sa boîte englobante, mesurée à la conversion.
      const size = node.kind === 'primitive' ? shapeSize(node.shape) : node.size;
      const half: Vec3 = [size.width / 2, size.height / 2, size.depth / 2];
      builder.addBox([-half[0], -half[1], -half[2]], half, world);
      return;
    }

    const contributing =
      node.kind === 'boolean' && node.op !== 'union' ? [node.baseId] : getChildIds(node);
    for (const childId of contributing) visit(childId, world);
  };

  for (const id of from) visit(id, getParentWorldMatrix(doc, id));
  return builder.build();
}
