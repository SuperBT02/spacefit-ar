import { useEffect, useMemo } from 'react';
import type { Bounds } from '@spacefit/core/geometry';
import type { DisplayUnit } from '@spacefit/core/units';
import { buildDimensionLines } from './buildDimensionLines';

interface DimensionLinesProps {
  bounds: Bounds;
  unit?: DisplayUnit;
  /** Champ de vision vertical de la caméra (degrés), pour dimensionner les étiquettes. */
  cameraFov?: number;
}

/** Cotes réelles L × P × H flottant autour de l'objet. */
export function DimensionLines({ bounds, unit = 'cm', cameraFov = 32 }: DimensionLinesProps) {
  const lines = useMemo(() => buildDimensionLines(bounds, { unit, cameraFov }), [bounds, unit, cameraFov]);
  useEffect(() => () => lines.dispose(), [lines]);
  return <primitive object={lines.object} />;
}
