import { assertNever } from '@spacefit/core/assertNever';
import type { NodeId, SceneDocument, SceneNode } from './types';

/** Enfants structurels d'un nœud, quel que soit son type. */
export function getChildIds(node: SceneNode): readonly NodeId[] {
  switch (node.kind) {
    case 'primitive':
    case 'asset':
      return [];
    case 'group':
      return node.childIds;
    case 'boolean':
      return [node.baseId, ...node.toolIds];
    case 'shell':
      return [node.sourceId];
    default:
      return assertNever(node);
  }
}

export function getNode(doc: SceneDocument, id: NodeId): SceneNode {
  const node = doc.nodes[id];
  if (!node) throw new Error(`Nœud introuvable : ${id}`);
  return node;
}

/** Parcours en profondeur de tout le document (parents avant enfants). */
export function* walk(doc: SceneDocument, from: readonly NodeId[] = doc.rootIds): Generator<SceneNode> {
  for (const id of from) {
    const node = getNode(doc, id);
    yield node;
    yield* walk(doc, getChildIds(node));
  }
}

/** Fichiers importés présents dans le document (nœuds `asset`). */
export function getAssetNodes(doc: SceneDocument): Extract<SceneNode, { kind: 'asset' }>[] {
  const found: Extract<SceneNode, { kind: 'asset' }>[] = [];
  for (const node of walk(doc)) if (node.kind === 'asset') found.push(node);
  return found;
}

export function countPrimitives(doc: SceneDocument): number {
  let count = 0;
  for (const node of walk(doc)) if (node.kind === 'primitive') count += 1;
  return count;
}

/** Ancêtre de premier niveau d'un nœud (lui-même s'il est à la racine). */
export function getRootId(doc: SceneDocument, id: NodeId): NodeId {
  let current = getNode(doc, id);
  while (current.parentId !== null) current = getNode(doc, current.parentId);
  return current.id;
}

/** Toutes les primitives d'un sous-arbre, dans l'ordre du document. */
export function getPrimitives(doc: SceneDocument, id: NodeId): Extract<SceneNode, { kind: 'primitive' }>[] {
  const node = getNode(doc, id);
  if (node.kind === 'primitive') return [node];
  return getChildIds(node).flatMap((childId) => getPrimitives(doc, childId));
}

/** Vrai si le nœud ou l'un de ses ancêtres est verrouillé. */
export function isLocked(doc: SceneDocument, id: NodeId): boolean {
  let current: SceneNode | undefined = getNode(doc, id);
  while (current) {
    if (current.locked) return true;
    current = current.parentId ? getNode(doc, current.parentId) : undefined;
  }
  return false;
}
