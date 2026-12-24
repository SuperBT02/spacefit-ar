import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { computeBounds, type Bounds } from '@spacefit/core/geometry';
import type { SceneDocument } from '@spacefit/core/scene';
import type { DisplayUnit } from '@spacefit/core/units';
import { DimensionLines } from '@/three/dimensions/DimensionLines';
import { SceneObject } from '@/three/SceneObject';
import { boundsRadius, frameBounds, VIEW_ANGLES } from '@/three/stage/framing';
import { QualityCanvas } from '@/three/stage/QualityCanvas';
import { RoomContext, roomContextBounds } from '@/three/stage/RoomContext';
import { StudioStage } from '@/three/stage/StudioStage';

interface ProductViewerProps {
  doc: SceneDocument;
  showDimensions: boolean;
  autoRotate: boolean;
  unit: DisplayUnit;
  /** Incrémenter pour recadrer la caméra (bouton « Recentrer »). */
  resetSignal: number;
  /** Mise en situation : mur, sol et silhouette humaine pour lire l'échelle. */
  context?: boolean;
}

/** Visionneuse 3D interactive d'un produit : orbite, zoom, cotes réelles, ombres. */
export function ProductViewer({ doc, showDimensions, autoRotate, unit, resetSignal, context = false }: ProductViewerProps) {
  const bounds = useMemo(() => computeBounds(doc), [doc]);
  // Avec la mise en situation, la caméra cadre aussi la silhouette posée à côté du meuble.
  const framed = useMemo(() => (context ? roomContextBounds(bounds) : bounds), [bounds, context]);
  const radius = boundsRadius(framed);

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
        {context && <RoomContext bounds={bounds} unit={unit} />}
      </StudioStage>
      <CameraRig bounds={framed} autoRotate={autoRotate} resetSignal={resetSignal} />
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

  const framedOnce = useRef(false);
  const lastReset = useRef(resetSignal);

  // Recadre quand l'objet, le ratio de la vue ou le signal de réinitialisation change.
  useEffect(() => {
    camera.aspect = aspect;
    let azimuth: number = VIEW_ANGLES.threeQuarterRight;
    let elevation = 18;
    // L'objet a seulement changé (finition, cote réglée au curseur) : on garde l'angle de vue
    // choisi par l'utilisateur, seule la distance s'adapte. « Recentrer » revient à la vue type.
    if (framedOnce.current && lastReset.current === resetSignal && controls.current) {
      const offset = camera.position.clone().sub(controls.current.target);
      const length = offset.length();
      if (length > 1e-6) {
        azimuth = (Math.atan2(offset.x, offset.z) * 180) / Math.PI;
        elevation = (Math.asin(Math.min(1, Math.max(-1, offset.y / length))) * 180) / Math.PI;
      }
    }
    framedOnce.current = true;
    lastReset.current = resetSignal;
    const target = frameBounds(camera, bounds, azimuth, elevation, FRAMING_MARGIN);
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
