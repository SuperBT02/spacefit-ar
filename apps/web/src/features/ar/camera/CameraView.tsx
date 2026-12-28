import { useThree } from '@react-three/fiber';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { MathUtils, Plane, Raycaster, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { cn } from '@/lib/cn';
import { QualityCanvas } from '@/three/stage/QualityCanvas';
import { useArStore } from '../arStore';
import { itemAt } from '../overlap';
import { CameraScene } from './CameraScene';
import type { Orientation } from './useDeviceOrientation';

/** Accès impératif à la caméra 3D depuis le DOM (gestes, gyroscope). */
export interface SceneBridge {
  camera: PerspectiveCamera;
  invalidate: () => void;
  /** Canvas WebGL de la scène (pour la capture photo). */
  canvas: HTMLCanvasElement;
  /** Rend immédiatement une image : garantit un tampon à jour avant une capture. */
  render: () => void;
}

interface CameraViewProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Le flux caméra est-il affiché (sinon : fond neutre, « aperçu sans caméra ») ? */
  live: boolean;
  bridgeRef: RefObject<SceneBridge | null>;
}

const GROUND = new Plane(new Vector3(0, 1, 0), 0);
/** Distance maximale de placement (m) : au-delà, viser l'horizon enverrait l'objet à l'infini. */
const MAX_DISTANCE = 12;

/**
 * Mode Caméra Live : le flux vidéo en fond, la scène 3D transparente par-dessus, et les
 * gestes tactiles — un doigt pour glisser l'objet sur le sol, deux pour le pivoter.
 */
export function CameraView({ videoRef, live, bridgeRef }: CameraViewProps) {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ offsetX: number; offsetZ: number } | { angle: number } | null>(null);
  const raycaster = useRef(new Raycaster());
  /** Toucher bref sur un autre meuble de la scène : il devient le meuble manipulé. */
  const tap = useRef<{ id: string; x: number; y: number } | null>(null);

  /** Point du sol (y = 0) sous un point de l'écran, ou `null` si on vise au-dessus de l'horizon. */
  const groundPoint = (event: { clientX: number; clientY: number; currentTarget: Element }): Vector3 | null => {
    const bridge = bridgeRef.current;
    if (!bridge) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    const ndc = new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    bridge.camera.updateMatrixWorld();
    raycaster.current.setFromCamera(ndc, bridge.camera);
    const hit = raycaster.current.ray.intersectPlane(GROUND, new Vector3());
    if (!hit || hit.distanceTo(bridge.camera.position) > MAX_DISTANCE) return null;
    return hit;
  };

  const twistAngle = (): number | null => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.atan2(b.y - a.y, b.x - a.x) : null;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      const point = groundPoint(event);
      const { placement, subject, others } = useArStore.getState();
      const onActive = point && subject ? itemAt([{ id: 'actif', subject, placement }], point.x, point.z) !== null : false;
      const other = point && !onActive ? itemAt(others, point.x, point.z) : null;
      tap.current = other ? { id: other.id, x: event.clientX, y: event.clientY } : null;
      // On mémorise l'écart doigt → objet : l'objet ne « saute » pas sous le doigt. Un geste
      // commencé sur un autre meuble ne déplace rien : c'est une sélection.
      gesture.current = point && !other ? { offsetX: placement.x - point.x, offsetZ: placement.z - point.z } : null;
    } else {
      tap.current = null;
      const angle = twistAngle();
      gesture.current = angle === null ? null : { angle };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current;
    if (!current) return;
    const store = useArStore.getState();
    if ('angle' in current) {
      const angle = twistAngle();
      if (angle === null) return;
      // Sens horaire à l'écran = sens horaire vu de dessus = rotation Y négative.
      store.rotateBy(-(angle - current.angle));
      current.angle = angle;
    } else if (pointers.current.size === 1) {
      const point = groundPoint(event);
      if (point) store.setPlacement({ x: point.x + current.offsetX, z: point.z + current.offsetZ });
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    gesture.current = null;
    const candidate = tap.current;
    tap.current = null;
    if (candidate && event.type === 'pointerup' && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) < 12) {
      useArStore.getState().selectItem(candidate.id);
    }
  };

  // Molette (ordinateur) : pivoter l'objet. Écouteur non passif pour bloquer le défilement.
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      useArStore.getState().rotateBy(event.deltaY * 0.0025);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div
      ref={surface}
      className="absolute inset-0 touch-none overflow-hidden bg-[#2b2a27] select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {/* Aperçu sans caméra : un fond neutre évoquant un mur et un sol. */}
      <div
        aria-hidden
        className={cn('absolute inset-0 bg-linear-to-b from-[#d9d4ca] from-45% via-[#c9c1b3] via-45% to-[#a99f8e]', live && 'hidden')}
      />
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        aria-label="Image de la caméra"
        className={cn('absolute inset-0 size-full object-cover', !live && 'hidden')}
      />
      <QualityCanvas transparent preserveDrawingBuffer frameloop="demand" camera={{ fov: 60, position: [0, 1.4, 0] }} className="absolute inset-0">
        <CameraScene />
        <Bridge bridgeRef={bridgeRef} />
      </QualityCanvas>
    </div>
  );
}

function Bridge({ bridgeRef }: { bridgeRef: RefObject<SceneBridge | null> }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    bridgeRef.current = { camera, invalidate, canvas: gl.domElement, render: () => gl.render(scene, camera) };
    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef, camera, invalidate, gl, scene]);
  return null;
}

/** Applique l'orientation du gyroscope à la caméra virtuelle (hors React, à chaque mesure). */
export function applyOrientation(bridge: SceneBridge | null, orientation: Orientation): void {
  if (!bridge) return;
  bridge.camera.rotation.order = 'YXZ';
  bridge.camera.rotation.x = -MathUtils.degToRad(orientation.pitch);
  bridge.camera.rotation.y = MathUtils.degToRad(orientation.yaw);
  bridge.invalidate();
}
