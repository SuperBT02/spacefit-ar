import { type Matrix4, Vector3 } from 'three';
import { assertNever } from '@spacefit/core/assertNever';
import { getNode, type NodeId, type PrimitiveShape, type SceneDocument } from '@spacefit/core/scene';
import { getParentWorldMatrix, transformToMatrix } from './bounds';
import { shapeSize } from './shapeSize';
import { shellCavityMatrix } from './shell';

/** Vues orthographiques du Blueprint. */
export type BlueprintView = 'top' | 'front' | 'side';

export type Point2 = readonly [u: number, v: number];

/**
 * Projection monde → plan de vue, en mètres, `v` vers le haut de l'écran :
 * - `top`   : vu de dessus, l'avant (+Z) en bas ;
 * - `front` : vu de face ;
 * - `side`  : profil gauche, l'avant (+Z) à droite.
 */
export function projectPoint(view: BlueprintView, x: number, y: number, z: number): Point2 {
  switch (view) {
    case 'top':
      return [x, -z];
    case 'front':
      return [x, y];
    case 'side':
      return [z, y];
    default:
      return assertNever(view);
  }
}

/** Convertit un déplacement dans le plan de vue en vecteur monde. */
export function unprojectDelta(view: BlueprintView, du: number, dv: number): [number, number, number] {
  switch (view) {
    case 'top':
      return [du, 0, -dv];
    case 'front':
      return [du, dv, 0];
    case 'side':
      return [0, dv, du];
    default:
      return assertNever(view);
  }
}

/** Enveloppe convexe 2D (chaîne monotone d'Andrew), sens antihoraire. */
export function convexHull(points: readonly Point2[]): Point2[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point2, a: Point2, b: Point2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = (list: readonly Point2[]) => {
    const hull: Point2[] = [];
    for (const point of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2] as Point2, hull[hull.length - 1] as Point2, point) <= 1e-12) {
        hull.pop();
      }
      hull.push(point);
    }
    hull.pop();
    return hull;
  };
  return [...build(sorted), ...build([...sorted].reverse())];
}

const RING = 32;

/** Points caractéristiques d'une primitive (repère local) dont l'enveloppe donne la silhouette. */
function shapePoints(shape: PrimitiveShape): Vector3[] {
  const corners = (hx: number, hy: number, hz: number) =>
    [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [-1, 1].map((sz) => new Vector3(sx * hx, sy * hy, sz * hz))));
  const rings = (rBottom: number, rTop: number, height: number) =>
    Array.from({ length: RING }, (_, i) => (i / RING) * Math.PI * 2).flatMap((angle) => [
      new Vector3(Math.cos(angle) * rBottom, -height / 2, Math.sin(angle) * rBottom),
      new Vector3(Math.cos(angle) * rTop, height / 2, Math.sin(angle) * rTop),
    ]);

  switch (shape.type) {
    case 'box':
      return corners(shape.width / 2, shape.height / 2, shape.depth / 2);
    case 'panel':
      return corners(shape.width / 2, shape.thickness / 2, shape.depth / 2);
    case 'cylinder':
      return rings(shape.radius, shape.radiusTop ?? shape.radius, shape.height);
    case 'tube':
      return shape.profile === 'round'
        ? rings(shape.outer / 2, shape.outer / 2, shape.length)
        : corners(shape.outer / 2, shape.length / 2, shape.outer / 2);
    case 'sphere': {
      const points: Vector3[] = [];
      for (let i = 0; i < RING; i += 1) {
        const a = (i / RING) * Math.PI * 2;
        const c = Math.cos(a) * shape.radius;
        const s = Math.sin(a) * shape.radius;
        points.push(new Vector3(c, s, 0), new Vector3(c, 0, s), new Vector3(0, c, s));
      }
      return points;
    }
    default:
      return assertNever(shape);
  }
}

export interface Outline {
  /** Pièce dessinée. */
  nodeId: NodeId;
  /** Nœud de premier niveau auquel elle appartient (celui qu'on sélectionne et déplace). */
  rootId: NodeId;
  /** `tool` : volume retiré par une opération (pointillés) ; `cavity` : intérieur d'un évidement. */
  role: 'solid' | 'tool' | 'cavity';
  points: Point2[];
}

/** Silhouettes projetées de toutes les primitives visibles du document. */
export function computeOutlines(doc: SceneDocument, view: BlueprintView): Outline[] {
  const outlines: Outline[] = [];

  const visit = (id: NodeId, parentMatrix: Matrix4, rootId: NodeId, role: Outline['role']): void => {
    const node = getNode(doc, id);
    if (!node.visible) return;
    const world = transformToMatrix(node.transform).premultiply(parentMatrix);
    switch (node.kind) {
      case 'primitive': {
        const points = shapePoints(node.shape).map((point) => {
          point.applyMatrix4(world);
          return projectPoint(view, point.x, point.y, point.z);
        });
        outlines.push({ nodeId: id, rootId, role, points: convexHull(points) });
        return;
      }
      case 'group':
        for (const childId of node.childIds) visit(childId, world, rootId, role);
        return;
      case 'boolean':
        visit(node.baseId, world, rootId, role);
        for (const toolId of node.toolIds) visit(toolId, world, rootId, node.op === 'union' ? role : 'tool');
        return;
      case 'shell': {
        visit(node.sourceId, world, rootId, role);
        // Trait intérieur : la cavité d'une pièce évidée, pour lire l'épaisseur de paroi.
        const source = getNode(doc, node.sourceId);
        if (source.kind === 'primitive' && source.visible) {
          const size = shapeSize(source.shape);
          const half: [number, number, number] = [size.width / 2, size.height / 2, size.depth / 2];
          const cavity = transformToMatrix(source.transform)
            .premultiply(world)
            .multiply(shellCavityMatrix([-half[0], -half[1], -half[2]], half, node.wall, node.openFaces));
          const points = shapePoints(source.shape).map((point) => {
            point.applyMatrix4(cavity);
            return projectPoint(view, point.x, point.y, point.z);
          });
          outlines.push({ nodeId: `${id}:cavity` as NodeId, rootId, role: 'cavity', points: convexHull(points) });
        }
        return;
      }
      case 'asset': {
        // Fichier importé : tracé de sa boîte englobante.
        const points = shapePoints({ type: 'box', ...node.size }).map((point) => {
          point.applyMatrix4(world);
          return projectPoint(view, point.x, point.y, point.z);
        });
        outlines.push({ nodeId: id, rootId, role, points: convexHull(points) });
        return;
      }
      default:
        assertNever(node);
    }
  };

  for (const rootId of doc.rootIds) visit(rootId, getParentWorldMatrix(doc, rootId), rootId, 'solid');
  return outlines;
}
