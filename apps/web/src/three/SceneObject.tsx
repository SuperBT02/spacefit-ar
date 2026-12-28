import { useMemo } from 'react';
import type { SceneDocument } from '@spacefit/core/scene';
import { useAssetModels } from './assets/useAssetModels';
import { buildSceneObject } from './buildSceneObject';

interface SceneObjectProps {
  doc: SceneDocument;
}

/** Affiche un `SceneDocument` dans une scène R3F (géométries et matières partagées en cache). */
export function SceneObject({ doc }: SceneObjectProps) {
  // Les fichiers importés arrivent après coup : la scène est reconstruite quand leur modèle est là.
  const models = useAssetModels(doc);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `models` invalide le graphe quand un modèle arrive
  const object = useMemo(() => buildSceneObject(doc), [doc, models]);
  return <primitive object={object} />;
}
