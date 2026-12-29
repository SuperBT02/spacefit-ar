import type { MaterialId, NodeId, SceneDocument, Vec3 } from '@spacefit/core/scene';
import type { Meters } from '@spacefit/core/units';
import { computeBounds } from './bounds';

/** Cadrage rapproché : le point à viser et le rayon de matière à montrer autour. */
export interface CloseUp {
  center: Vec3;
  radius: Meters;
}

/** On montre entre 10 et 30 cm de matière : assez près pour lire un tissage, assez loin pour situer la pièce. */
const MIN_RADIUS: Meters = 0.1;
const MAX_RADIUS: Meters = 0.3;

/**
 * Où regarder de près quand la matière d'une partie change. Une partie réunit souvent
 * plusieurs pièces éloignées (quatre pieds) : viser le centre de l'ensemble montrerait du
 * vide. On retient donc UNE pièce, la plus en avant à droite, côté d'où vient la caméra, et on
 * vise son angle avant, haut et droit, là où trois faces de la matière sont visibles.
 *
 * `null` si aucune pièce visible ne porte cette matière (ou seulement un fichier importé,
 * dont les pièces n'ont pas de boîte propre dans le document).
 */
export function closeUpFrame(doc: SceneDocument, materialId: MaterialId): CloseUp | null {
  let best: { id: NodeId; score: number } | null = null;
  for (const node of Object.values(doc.nodes)) {
    if (node.kind !== 'primitive' || node.materialId !== materialId || !node.visible) continue;
    const bounds = computeBounds(doc, [node.id]);
    const score = bounds.max[0] + bounds.max[2];
    if (!best || score > best.score) best = { id: node.id, score };
  }
  if (!best) return null;

  const { min, max, size } = computeBounds(doc, [best.id]);
  const pieceRadius = Math.hypot(size.width, size.depth, size.height) / 2;
  const radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, pieceRadius));
  // Une grande pièce (plateau, assise) : on se place près de son angle, sans en sortir.
  const inset = (low: number, high: number): number => Math.max((low + high) / 2, high - radius * 0.6);
  return { center: [inset(min[0], max[0]), inset(min[1], max[1]), inset(min[2], max[2])], radius };
}
