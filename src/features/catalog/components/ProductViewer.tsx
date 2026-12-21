import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { computeBounds, type Bounds } from '@/core/geometry';
import type { SceneDocument } from '@/core/scene';
import type { DisplayUnit } from '@/core/units';
import { DimensionLines } from '@/three/dimensions/DimensionLines';
import { SceneObject } from '@/three/SceneObject';
import { boundsRadius, frameBounds, VIEW_ANGLES } from '@/three/stage/framing';
import { QualityCanvas } from '@/three/stage/QualityCanvas';
import { StudioStage } from '@/three/stage/StudioStage';

interface ProductViewerProps {
  doc: SceneDocument;
  showDimensions: boolean;
  autoRotate: boolean;
  unit: DisplayUnit;
  /** Incrémenter pour recadrer la caméra (bouton « Recentrer »). */
  resetSignal: number;
}

/** Visionneuse 3D interactive d'un produit : orbite, zoom, cotes réelles, ombres. */
export function ProductViewer({ doc, showDimensions, autoRotate, unit, resetSignal }: ProductViewerProps) {
  const bounds = useMemo(() => computeBounds(doc), [doc]);
  const radius = boundsRadius(bounds);

  return (
    <QualityCanvas
      // Rendu à la demande : aucune frame calculée tant que rien ne bouge (batterie mobile).
      frameloop={autoRotate ? 'always' : 'demand'}
      camera={{ fov: 32, position: [2, 1.4, 3] }}
      className="touch-none"
    >
      <StudioStage radius={radius}>
        <SceneObject doc={doc} />
        {showDimensions && <DimensionLines bounds={bounds} unit={unit} />}
      </StudioStage>
      <CameraRig bounds={bounds} autoRotate={autoRotate} resetSignal={resetSignal} />
    </QualityCanvas>
  );
}

interface CameraRigProps {
  bounds: Bounds;
  autoRotate: boolean;
  resetSignal: number;
}

/** Marge de cadrage : laisse la place aux lignes de cotes qui débordent de l'objet. */
const FRAMING_MARGIN = 1.28;

function CameraRig({ bounds, autoRotate, resetSignal }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const aspect = useThree((state) => state.size.width / state.size.height);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const radius = boundsRadius(bounds);

  // Recadre quand l'objet, le ratio de la vue ou le signal de réinitialisation change.
  useEffect(() => {
    camera.aspect = aspect;
    const target = frameBounds(camera, bounds, VIEW_ANGLES.threeQuarterRight, 18, FRAMING_MARGIN);
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }
    invalidate();
  }, [camera, bounds, aspect, resetSignal, invalidate]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      autoRotate={autoRotate}
      autoRotateSpeed={0.9}
      minDistance={radius * 1.3}
      maxDistance={radius * 7}
      minPolarAngle={0.15}
      maxPolarAngle={Math.PI / 2 - 0.04}
    />
  );
}
