import { createDocumentId, createNodeId } from './ids';
import { CURRENT_SCHEMA_VERSION, IDENTITY_TRANSFORM, type SceneDocument } from './types';

/**
 * Migration de schéma, pure : rend un document à la version courante sans toucher à l'original.
 *
 * v1 → v2 : la v2 AJOUTE le nœud `asset` (fichier CAO importé) et ne change rien d'autre. Un
 * document v1 est donc un document v2 valide dès que son numéro est mis à jour. La v1 reste
 * lisible telle quelle (créations locales, liens partagés) : on ne migre qu'au moment d'écrire
 * quelque chose que la v1 ne sait pas dire.
 */
export function migrateDocument(doc: SceneDocument): SceneDocument {
  if (doc.schemaVersion === CURRENT_SCHEMA_VERSION) return doc;
  return { ...doc, schemaVersion: CURRENT_SCHEMA_VERSION };
}

export interface ImportedAsset {
  assetId: string;
  /** Empreinte du modèle web converti. */
  sha256: string;
  name: string;
  /** Cotes mesurées par la conversion (m). */
  size: { width: number; depth: number; height: number };
}

/** Création faite d'un seul fichier importé, posé au sol à l'origine, face avant vers `+Z`. */
export function createAssetDocument(asset: ImportedAsset, now = Date.now()): SceneDocument {
  const nodeId = createNodeId();
  return {
    schemaVersion: 2,
    id: createDocumentId(),
    name: asset.name,
    rootIds: [nodeId],
    nodes: {
      [nodeId]: {
        id: nodeId,
        name: asset.name,
        parentId: null,
        visible: true,
        locked: false,
        kind: 'asset',
        assetId: asset.assetId,
        sha256: asset.sha256,
        size: { ...asset.size },
        partMaterials: {},
        transform: { ...IDENTITY_TRANSFORM, position: [0, Math.round((asset.size.height / 2) * 1e6) / 1e6, 0] },
      },
    },
    materials: {},
    meta: { source: 'studio', createdAt: now, updatedAt: now },
  };
}
