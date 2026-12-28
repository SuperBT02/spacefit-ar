import { type Matrix4 } from 'three';
import { BoundsBuilder, getParentWorldMatrix, shapeSize, transformToMatrix, type Bounds } from '@spacefit/core/geometry';
import { getNode, type NodeId, type SceneDocument, type Vec3 } from '@spacefit/core/scene';
import { evaluateNode } from './evaluate';

/**
 * Dimensions hors-tout RÉELLES (repère monde), opérations CSG comprises : après une coupe,
 * la boîte englobante rétrécit bien. Les primitives restent calculées analytiquement.
 */
export function computeExactBounds(doc: SceneDocument, from: readonly NodeId[] = doc.rootIds): Bounds {
  const builder = new BoundsBuilder();

  const visit = (id: NodeId, parentMatrix: Matrix4): void => {
    const node = getNode(doc, id);
    if (!node.visible) return;
    const world = transformToMatrix(node.transform).premultiply(parentMatrix);

    if (node.kind === 'primitive' || node.kind === 'asset') {
      const size = node.kind === 'primitive' ? shapeSize(node.shape) : node.size;
      const half: Vec3 = [size.width / 2, size.height / 2, size.depth / 2];
      builder.addBox([-half[0], -half[1], -half[2]], half, world);
    } else if (node.kind === 'group') {
      for (const childId of node.childIds) visit(childId, world);
    } else {
      const { geometry } = evaluateNode(doc, id);
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      if (box && !box.isEmpty()) builder.addBox(box.min.toArray(), box.max.toArray(), world);
    }
  };

  for (const id of from) visit(id, getParentWorldMatrix(doc, id));
  return builder.build();
}
