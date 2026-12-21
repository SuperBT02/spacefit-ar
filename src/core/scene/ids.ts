import type { NodeId } from './types';

/** Identifiant unique court pour un nœud créé dans le Studio. */
export function createNodeId(): NodeId {
  return `n_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}` as NodeId;
}

/** Identifiant unique d'un document (création). */
export function createDocumentId(): string {
  return `c_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}
