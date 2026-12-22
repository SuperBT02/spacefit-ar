import { Canvas, useThree } from '@react-three/fiber';
import { createXRStore, IfInSessionMode, useXR, useXRHitTest, XR, XRDomOverlay } from '@react-three/xr';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DirectionalLight, HemisphereLight, Matrix4, Mesh, PlaneGeometry, ShadowMaterial, Vector3, type Group } from 'three';
import { XREstimatedLight } from 'three/addons/webxr/XREstimatedLight.js';
import { getStudioEnvironment } from '@/three/stage/environment';
import { useQuality } from '@/three/stage/useQuality';
import { useArStore } from '../arStore';
import { footprintRadius, PlacedObject } from '../PlacedObject';

/** Conteneur de l'interface superposée à la caméra pendant la session (DOM overlay). */
const overlayRoot = typeof document === 'undefined' ? undefined : document.createElement('div');

/**
 * Session WebXR `immersive-ar` (Chrome Android + ARCore). Les entrées manettes / mains
 * sont désactivées : l'objet se pilote par l'interface superposée (DOM overlay).
 *
 * ATTENTION : `customSessionInit` REMPLACE entièrement la demande de session construite
 * par la librairie. Il doit donc tout lister : `local-floor` (repère au sol), `hit-test`
 * (détection des surfaces) et `dom-overlay` (interface), plus `light-estimation` en
 * option pour éclairer l'objet comme la pièce réelle.
 */
export const xrStore = createXRStore({
  controller: false,
  hand: false,
  gaze: false,
  transientPointer: false,
  screenInput: false,
  offerSession: false,
  emulate: false,
  ...(overlayRoot && { domOverlay: overlayRoot }),
  customSessionInit: {
    requiredFeatures: ['local-floor', 'hit-test', 'dom-overlay'],
    optionalFeatures: ['light-estimation'],
    ...(overlayRoot && { domOverlay: { root: overlayRoot } }),
  },
});

interface XrViewProps {
  /** Interface affichée par-dessus la caméra pendant la session. */
  overlay: ReactNode;
  /** Appelé quand la session se termine (bouton retour du système, fermeture…). */
  onSessionEnd: () => void;
}

/** Vue AR native : détection du sol, réticule de placement, ancrage à l'échelle 1:1. */
export function XrView({ overlay, onSessionEnd }: XrViewProps) {
  const { profile } = useQuality();
  return (
    <Canvas
      className="absolute inset-0"
      shadows={profile.shadows ? 'percentage' : false}
      dpr={[1, profile.maxDpr]}
      gl={{ antialias: profile.antialias, alpha: true, preserveDrawingBuffer: true }}
      camera={{ fov: 60, near: 0.05, far: 60 }}
    >
      <XR store={xrStore}>
        <SessionWatcher onSessionEnd={onSessionEnd} />
        <IfInSessionMode allow="immersive-ar">
          <XrScene />
          <XRDomOverlay style={{ position: 'absolute', inset: 0 }}>{overlay}</XRDomOverlay>
        </IfInSessionMode>
      </XR>
    </Canvas>
  );
}

function SessionWatcher({ onSessionEnd }: { onSessionEnd: () => void }) {
  const session = useXR((state) => state.session);
  const started = useRef(false);
  useEffect(() => {
    if (session) started.current = true;
    else if (started.current) {
      started.current = false;
      onSessionEnd();
    }
  }, [session, onSessionEnd]);
  return null;
}

const hitMatrix = new Matrix4();

function XrScene() {
  const subject = useArStore((state) => state.subject);
  const placed = useArStore((state) => state.placed);
  const rotation = useArStore((state) => state.placement.rotation);
  const showDimensions = useArStore((state) => state.showDimensions);
  const placeRequest = useArStore((state) => state.placeRequest);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const gl = useThree((state) => state.gl);
  const { profile } = useQuality();

  const reticle = useRef<Group>(null);
  const hitPosition = useRef<Vector3 | null>(null);
  const [anchor, setAnchor] = useState<{ position: [number, number, number]; yaw: number } | null>(null);
  const radius = subject ? Math.max(footprintRadius(subject.doc), 0.3) : 0.5;

  // Une nouvelle session repart du mode « viser le sol ».
  useEffect(() => {
    useArStore.getState().setPlaced(false);
    return () => {
      useArStore.getState().setPlaced(false);
      useArStore.getState().setSurfaceFound(false);
    };
  }, []);

  // Rayon lancé depuis le centre de l'écran vers les surfaces détectées par ARCore.
  useXRHitTest(
    (results, getWorldMatrix) => {
      const [first] = results;
      const found = !!first && getWorldMatrix(hitMatrix, first);
      if (found) {
        hitPosition.current ??= new Vector3();
        hitPosition.current.setFromMatrixPosition(hitMatrix);
        reticle.current?.position.copy(hitPosition.current);
      } else {
        hitPosition.current = null;
      }
      if (reticle.current) reticle.current.visible = found && !useArStore.getState().placed;
      useArStore.getState().setSurfaceFound(found);
    },
    'viewer',
    // Plans détectés, et points caractéristiques en attendant : le sol est trouvé plus vite.
    ['plane', 'point'],
  );

  // « Placer ici » : l'objet est posé sur le réticule, face tournée vers l'utilisateur.
  useEffect(() => {
    if (placeRequest === 0 || !hitPosition.current) return;
    const position = hitPosition.current;
    const viewer = camera.getWorldPosition(new Vector3());
    setAnchor({ position: [position.x, position.y, position.z], yaw: Math.atan2(viewer.x - position.x, viewer.z - position.z) });
    useArStore.getState().setPlacement({ rotation: 0 });
    useArStore.getState().setPlaced(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeRequest]);

  /* ── Lumière : valeurs par défaut, remplacées par l'estimation de la pièce si disponible ── */
  const lights = useMemo(() => {
    const key = new DirectionalLight('#ffffff', 2);
    key.castShadow = profile.shadows;
    if (profile.shadows) {
      key.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.012;
      key.shadow.radius = 6;
    }
    const sky = new HemisphereLight('#ffffff', '#8a7f72', 0.9);
    const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.32 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    return { key, sky, floor };
  }, [profile.shadows, profile.shadowMapSize]);

  useEffect(() => {
    scene.environment = getStudioEnvironment(gl);
    scene.environmentIntensity = 0.7;
    let estimated: XREstimatedLight | null = null;
    const onStart = () => {
      if (!estimated) return;
      scene.add(estimated);
      lights.sky.visible = false;
      if (estimated.environment) scene.environment = estimated.environment;
    };
    const onEnd = () => {
      if (!estimated) return;
      scene.remove(estimated);
      lights.sky.visible = true;
      scene.environment = getStudioEnvironment(gl);
    };
    try {
      estimated = new XREstimatedLight(gl);
      estimated.addEventListener('estimationstart', onStart);
      estimated.addEventListener('estimationend', onEnd);
    } catch (error) {
      console.warn('Estimation de lumière WebXR indisponible :', error);
    }
    return () => {
      estimated?.removeEventListener('estimationstart', onStart);
      estimated?.removeEventListener('estimationend', onEnd);
      if (estimated) scene.remove(estimated);
      scene.environment = null;
      lights.key.shadow.map?.dispose();
      lights.floor.geometry.dispose();
      (lights.floor.material as ShadowMaterial).dispose();
    };
  }, [gl, scene, lights]);

  // L'ombre portée suit l'ancre.
  useEffect(() => {
    if (!anchor) return;
    const [x, y, z] = anchor.position;
    const { key, floor } = lights;
    key.position.set(x + radius * 1.2, y + radius * 4 + 1, z + radius * 1.6);
    key.target.position.set(x, y, z);
    key.target.updateMatrixWorld();
    const reach = radius * 2.4;
    const shadowCamera = key.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -reach;
    shadowCamera.right = shadowCamera.top = reach;
    shadowCamera.near = 0.1;
    shadowCamera.far = radius * 10 + 4;
    shadowCamera.updateProjectionMatrix();
    floor.position.set(x, y + 0.001, z);
    floor.scale.setScalar(reach * 3);
  }, [anchor, lights, radius]);

  if (!subject) return null;
  return (
    <>
      <primitive object={lights.key} />
      <primitive object={lights.key.target} />
      <primitive object={lights.sky} />

      {/* Réticule : un anneau au sol, à la taille de l'emprise réelle de l'objet. */}
      <group ref={reticle} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[radius * 0.94, radius, 64]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[radius * 0.94, 64]} />
          <meshBasicMaterial color="#1d4a3e" transparent opacity={0.22} depthWrite={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.02, 24]} />
          <meshBasicMaterial color="#ffffff" depthWrite={false} />
        </mesh>
      </group>

      {anchor && placed && (
        <>
          <primitive object={lights.floor} />
          <group position={anchor.position} rotation={[0, anchor.yaw + rotation, 0]}>
            <PlacedObject doc={subject.doc} showDimensions={showDimensions} cameraFov={60} />
          </group>
        </>
      )}
    </>
  );
}
