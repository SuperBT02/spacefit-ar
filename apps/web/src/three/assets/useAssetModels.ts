import { useEffect, useSyncExternalStore } from 'react';
import { getAssetNodes, type SceneDocument } from '@spacefit/core/scene';
import { getAssetModel, getAssetModelsVersion, loadAssetModel, subscribeAssetModels } from './assetModels';

/**
 * Charge les modèles des fichiers importés d'un document et rend un compteur qui change quand
 * l'un d'eux arrive : à mettre dans les dépendances de ce qui appelle `buildSceneObject`.
 * Sans fichier importé (toute la démo), ne fait rien.
 */
export function useAssetModels(doc: SceneDocument | null | undefined): number {
  const version = useSyncExternalStore(subscribeAssetModels, getAssetModelsVersion, getAssetModelsVersion);
  useEffect(() => {
    if (!doc) return;
    for (const node of getAssetNodes(doc)) {
      if (!getAssetModel(node.sha256)) void loadAssetModel({ assetId: node.assetId, sha256: node.sha256 }).catch(() => undefined);
    }
  }, [doc, version]);
  return version;
}

/** Attend les modèles d'un document avant un rendu hors écran ou un export. Un échec laisse la boîte englobante. */
export async function ensureAssetModels(doc: SceneDocument): Promise<void> {
  await Promise.all(getAssetNodes(doc).map((node) => loadAssetModel({ assetId: node.assetId, sha256: node.sha256 }).catch(() => undefined)));
}
