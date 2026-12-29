import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { Vector3, type PerspectiveCamera } from 'three';
import { computeBounds, type Bounds, type CloseUp } from '@spacefit/core/geometry';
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
  /**
   * Gros plan sur une partie du meuble (zoom automatique après un changement de matière).
   * `key` change à chaque demande, même pour la même partie. `null` : vue d'ensemble.
   */
  closeUp?: (CloseUp & { key: number }) | null;
}

/** Visionneuse 3D interactive d'un produit : orbite, zoom, cotes réelles, ombres. */
export function ProductViewer({ doc, showDimensions, autoRotate, unit, resetSignal, context = false, closeUp = null }: ProductViewerProps) {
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
      <CameraRig bounds={framed} autoRotate={autoRotate} resetSignal={resetSignal} closeUp={closeUp} />
    </QualityCanvas>
  );
}

interface CameraRigProps {
  bounds: Bounds;
  autoRotate: boolean;
  resetSignal: number;
  closeUp: (CloseUp & { key: number }) | null;
}

/** Angle du gros plan : de trois quarts, un peu au-dessus, pour voir trois faces de la matière. */
const CLOSE_UP_AZIMUTH = 38;
const CLOSE_UP_ELEVATION = 24;

interface Pose {
  position: Vector3;
  target: Vector3;
}

/** Marge de cadrage : laisse la place aux lignes de cotes qui débordent de l'objet. */
const FRAMING_MARGIN = 1.28;

function CameraRig({ bounds, autoRotate, resetSignal, closeUp }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const aspect = useThree((state) => state.size.width / state.size.height);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const radius = boundsRadius(bounds);

  const framedOnce = useRef(false);
  const lastReset = useRef(resetSignal);
  // Mouvement de caméra en cours (zoom automatique) : muté à chaque frame, jamais d'état React.
  const travel = useRef<{ from: Pose; to: Pose; start: number; duration: number } | null>(null);
  const zoomed = useRef(false);
  const closeUpKey = closeUp?.key ?? null;

  // Recadre quand l'objet, le ratio de la vue ou le signal de réinitialisation change.
  useEffect(() => {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    // En gros plan, changer de matière recrée l'objet sans que la caméra doive bouger.
    if (zoomed.current && lastReset.current === resetSignal) {
      invalidate();
      return;
    }
    zoomed.current = false;
    travel.current = null;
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

  // Zoom automatique : la caméra va vers la partie modifiée, ou revient à la vue d'ensemble.
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit || (closeUpKey === null && !zoomed.current)) return;
    const from: Pose = { position: camera.position.clone(), target: orbit.target.clone() };
    let to: Pose;
    if (closeUp) {
      const verticalFov = (camera.fov * Math.PI) / 180;
      const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
      const distance = closeUp.radius / Math.sin(Math.min(verticalFov, horizontalFov) / 2);
      const azimuth = (CLOSE_UP_AZIMUTH * Math.PI) / 180;
      const elevation = (CLOSE_UP_ELEVATION * Math.PI) / 180;
      const target = new Vector3(...closeUp.center);
      to = {
        target,
        position: new Vector3(
          target.x + distance * Math.sin(azimuth) * Math.cos(elevation),
          target.y + distance * Math.sin(elevation),
          target.z + distance * Math.cos(azimuth) * Math.cos(elevation),
        ),
      };
    } else {
      // Retour : la vue type, calculée sur une copie pour ne pas déplacer la caméra d'un coup.
      const probe = camera.clone();
      const target = frameBounds(probe, bounds, VIEW_ANGLES.threeQuarterRight, 18, FRAMING_MARGIN);
      to = { target, position: probe.position.clone() };
    }
    zoomed.current = closeUp !== null;
    // Animations réduites : on change de cadrage sans mouvement.
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const distance = from.position.distanceTo(to.position);
    travel.current = { from, to, start: performance.now(), duration: still ? 0 : Math.min(1100, 500 + distance * 220) };
    invalidate();
    // `closeUp` et `bounds` sont lus à l'instant de la demande : seule `closeUpKey` la déclenche.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeUpKey]);

  // Un geste de l'utilisateur arrête le mouvement : il garde la main.
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    const stop = () => {
      travel.current = null;
    };
    orbit.addEventListener('start', stop);
    return () => orbit.removeEventListener('start', stop);
  }, []);

  useFrame(() => {
    const move = travel.current;
    const orbit = controls.current;
    if (!move || !orbit) return;
    const t = move.duration === 0 ? 1 : Math.min(1, (performance.now() - move.start) / move.duration);
    const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    camera.position.lerpVectors(move.from.position, move.to.position, eased);
    orbit.target.lerpVectors(move.from.target, move.to.target, eased);
    camera.lookAt(orbit.target);
    if (t >= 1) {
      travel.current = null;
      orbit.update();
    }
    invalidate();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      autoRotate={autoRotate}
      autoRotateSpeed={0.9}
      // Le gros plan s'approche bien plus près que la vue d'ensemble ne le permet.
      minDistance={closeUp ? 0.12 : radius * 1.3}
      maxDistance={radius * 7}
      minPolarAngle={0.15}
      maxPolarAngle={Math.PI / 2 - 0.04}
    />
  );
}
