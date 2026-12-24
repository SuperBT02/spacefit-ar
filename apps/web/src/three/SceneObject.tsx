import { useMemo } from 'react';
import type { SceneDocument } from '@spacefit/core/scene';
import { buildSceneObject } from './buildSceneObject';

interface SceneObjectProps {
  doc: SceneDocument;
}

/** Affiche un `SceneDocument` dans une scène R3F (géométries et matières partagées en cache). */
export function SceneObject({ doc }: SceneObjectProps) {
  const object = useMemo(() => buildSceneObject(doc), [doc]);
  return <primitive object={object} />;
}
