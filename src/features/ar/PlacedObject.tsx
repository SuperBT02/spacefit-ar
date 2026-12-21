import { useMemo } from 'react';
import { computeExactBounds } from '@/core/csg';
import type { Bounds } from '@/core/geometry';
import type { SceneDocument } from '@/core/scene';
import { usePrefsStore } from '@/stores/prefsStore';
import { DimensionLines } from '@/three/dimensions/DimensionLines';
import { SceneObject } from '@/three/SceneObject';

interface PlacedObjectProps {
  doc: SceneDocument;
  showDimensions: boolean;
  /** Champ de vision de la caméra, pour dimensionner les étiquettes de cotes. */
  cameraFov: number;
}

/**
 * L'objet essayé, à l'échelle réelle 1:1 (aucune mise à l'échelle : le document est déjà
 * en mètres). Il est recentré pour que son origine soit le centre de son emprise au sol :
 * la position et la rotation du parent le déplacent donc « par les pieds ».
 */
export function PlacedObject({ doc, showDimensions, cameraFov }: PlacedObjectProps) {
  const unit = usePrefsStore((state) => state.unit);
  const { offset, bounds } = useMemo(() => {
    const exact = computeExactBounds(doc);
    const [cx, , cz] = exact.center;
    const y0 = exact.min[1];
    const centered: Bounds = {
      min: [exact.min[0] - cx, 0, exact.min[2] - cz],
      max: [exact.max[0] - cx, exact.max[1] - y0, exact.max[2] - cz],
      center: [0, (exact.max[1] - y0) / 2, 0],
      size: exact.size,
    };
    return { offset: [-cx, -y0, -cz] as const, bounds: centered };
  }, [doc]);

  return (
    <>
      <group position={offset}>
        <SceneObject doc={doc} />
      </group>
      {showDimensions && <DimensionLines bounds={bounds} unit={unit} cameraFov={cameraFov} />}
    </>
  );
}

/** Rayon au sol de l'objet (m) : sert à dimensionner l'ombre et le réticule. */
export function footprintRadius(doc: SceneDocument): number {
  const { width, depth } = computeExactBounds(doc).size;
  return Math.hypot(width, depth) / 2;
}
