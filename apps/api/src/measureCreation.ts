import { computeExactBounds } from '@spacefit/core/csg';
import { getAssetNodes } from '@spacefit/core/scene/queries';
import { isSceneDocument } from '@spacefit/core/scene/validate';
import type { Dimensions, UserData } from './ports';

/** Cotes hors-tout d'un document, au dixième de millimètre. `null` si le document est vide. */
export function measure(document: Parameters<typeof computeExactBounds>[0]): Dimensions | null {
  if (document.rootIds.length === 0) return null;
  const { size } = computeExactBounds(document);
  const round = (value: number): number => Math.round(value * 10000) / 10000;
  const dimensions = { width: round(size.width), depth: round(size.depth), height: round(size.height) };
  return dimensions.width > 0 && dimensions.depth > 0 && dimensions.height > 0 ? dimensions : null;
}

export type MeasuredCreation =
  | { ok: true; revision: number; dimensions: Dimensions }
  | { ok: false; reason: 'creation_missing' | 'invalid_document' | 'stale_asset' | 'empty_document' };

/**
 * Lit une création de l'atelier EN BASE et la mesure : les cotes d'une version figée ou d'un
 * meuble publié ne sont jamais reprises de la requête. Un fichier importé décrit dans le
 * document par l'appareil est d'abord confronté à la base (prêt, mêmes cotes, même empreinte).
 */
export async function measureCreation(data: UserData, orgId: string, creationId: string): Promise<MeasuredCreation> {
  const creation = await data.getCreation(orgId, creationId);
  if (!creation || creation.deletedAt !== null) return { ok: false, reason: 'creation_missing' };
  if (!isSceneDocument(creation.document)) return { ok: false, reason: 'invalid_document' };
  for (const node of getAssetNodes(creation.document)) {
    const stored = await data.assets.get(orgId, node.assetId);
    const model = stored?.asset.derivatives.find((derivative) => derivative.kind === 'web');
    const size = stored?.asset.dimensions;
    const sameSize = size !== null && size !== undefined && (['width', 'depth', 'height'] as const).every((axis) => Math.abs(size[axis] - node.size[axis]) < 1e-4);
    if (stored?.asset.status !== 'ready' || model?.sha256 !== node.sha256 || !sameSize) return { ok: false, reason: 'stale_asset' };
  }
  const dimensions = measure(creation.document);
  return dimensions ? { ok: true, revision: creation.revision, dimensions } : { ok: false, reason: 'empty_document' };
}

/** Réponse de l'API pour chaque refus de mesure. */
export const MEASURE_REFUSALS = {
  creation_missing: [409, 'creation_missing', 'La création est introuvable dans l’atelier.'],
  invalid_document: [409, 'invalid_document', 'Cette création n’est pas un document SpaceFit valide.'],
  stale_asset: [409, 'invalid_document', 'Cette création contient un fichier importé qui n’est plus à jour. Rouvrez-la, puis réessayez.'],
  empty_document: [409, 'empty_document', 'Cette création est vide : rien à partager.'],
} as const;
