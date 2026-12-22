import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { createXRStore, IfInSessionMode, useXR, useXRHitTest, XR, XRDomOverlay } from '@react-three/xr';
import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  Mesh,
  Plane,
  PlaneGeometry,
  Raycaster,
  ShadowMaterial,
  Vector2,
  Vector3,
  type Group,
} from 'three';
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
 * (détection des surfaces) et `dom-overlay` (interface), plus en option `light-estimation`
 * (éclairer l'objet comme la pièce réelle) et `anchors` (ancrage contre la dérive).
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
    // `anchors` : l'objet reste accroché au monde réel même si le suivi se recale.
    optionalFeatures: ['light-estimation', 'anchors'],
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
          <XRDomOverlay style={{ position: 'absolute', inset: 0 }}>
            <GestureLayer />
            {overlay}
          </XRDomOverlay>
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

/* ── Pont scène ↔ gestes ──────────────────────────────────────────────────────────────── */

/**
 * Les gestes sont captés par le DOM (surcouche) mais agissent sur la scène : ce pont,
 * renseigné par `XrScene`, leur donne accès au sol et à la position de l'objet sans
 * passer par un rendu React à chaque mouvement du doigt.
 */
interface XrInteraction {
  /** Point du plan de pose sous un point de l'écran (coordonnées normalisées −1…1). */
  groundPoint: (ndcX: number, ndcY: number) => { x: number; z: number } | null;
  getPosition: () => { x: number; z: number };
  setPosition: (x: number, z: number) => void;
  beginDrag: () => void;
  endDrag: () => void;
}

let interaction: XrInteraction | null = null;

/** Distance maximale (m) à laquelle on peut glisser l'objet depuis le téléphone. */
const MAX_REACH = 10;

/**
 * Gestes en AR native, comme en mode caméra : un doigt glisse l'objet sur le sol, deux
 * doigts le pivotent. Couche plein écran placée SOUS les boutons de l'interface.
 */
function GestureLayer() {
  const placed = useArStore((state) => state.placed);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ offsetX: number; offsetZ: number } | { angle: number } | null>(null);

  const ground = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return interaction?.groundPoint(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1) ?? null;
  };
  const twist = (): number | null => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.atan2(b.y - a.y, b.x - a.x) : null;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      const point = ground(event);
      const position = interaction.getPosition();
      gesture.current = point ? { offsetX: position.x - point.x, offsetZ: position.z - point.z } : null;
      if (point) interaction.beginDrag();
    } else {
      const angle = twist();
      gesture.current = angle === null ? null : { angle };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current;
    if (!current || !interaction) return;
    if ('angle' in current) {
      const angle = twist();
      if (angle === null) return;
      useArStore.getState().rotateBy(-(angle - current.angle));
      current.angle = angle;
    } else if (pointers.current.size === 1) {
      const point = ground(event);
      if (point) interaction.setPosition(point.x + current.offsetX, point.z + current.offsetZ);
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) interaction?.endDrag();
    gesture.current = null;
  };

  if (!placed) return null;
  return (
    <div
      style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  );
}

/* ── Scène ────────────────────────────────────────────────────────────────────────────── */

const hitMatrix = new Matrix4();
const hitNormal = new Vector3();
const hitPoint = new Vector3();
/** Une surface est « horizontale » si sa normale pointe vers le haut à 25° près. */
const HORIZONTAL_MIN_UP = 0.9;
/** Au-delà de 25 cm au-dessus du point le plus bas vu, la surface n'est plus le sol. */
const RAISED_THRESHOLD = 0.25;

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
  /** Groupe ancré : l'objet, son ombre et sa lumière se déplacent ensemble. */
  const rig = useRef<Group>(null);
  const position = useRef(new Vector3());
  const yaw = useRef(0);
  const hasPosition = useRef(false);
  /** Dernier résultat valide du réticule : un sol ou une surface horizontale. */
  const lastHit = useRef<{ result: XRHitTestResult; point: Vector3 } | null>(null);
  /** Niveau du sol : la surface horizontale la plus basse rencontrée. */
  const floorLevel = useRef(Infinity);
  const anchor = useRef<XRAnchor | null>(null);
  const dragging = useRef(false);
  /** Une ancre doit être (re)créée à la position courante à la prochaine image. */
  const anchorPending = useRef(false);
  const radius = subject ? Math.max(footprintRadius(subject.doc), 0.3) : 0.5;

  const releaseAnchor = () => {
    try {
      anchor.current?.delete();
    } catch {
      // L'ancre a déjà été libérée par le système.
    }
    anchor.current = null;
  };

  // Une nouvelle session repart du mode « viser le sol ».
  useEffect(() => {
    useArStore.getState().setPlaced(false);
    return () => {
      releaseAnchor();
      useArStore.getState().setPlaced(false);
      useArStore.getState().setSurface('none');
    };
  }, []);

  // « Repositionner » : on lâche l'ancre, le réticule reprend la main.
  useEffect(() => {
    if (!placed) {
      releaseAnchor();
      anchorPending.current = false;
    }
  }, [placed]);

  // Rayon lancé depuis le centre de l'écran vers les surfaces détectées par ARCore.
  useXRHitTest(
    (results, getWorldMatrix) => {
      const store = useArStore.getState();
      const [first] = results;
      if (!first || !getWorldMatrix(hitMatrix, first)) {
        lastHit.current = null;
        if (reticle.current) reticle.current.visible = false;
        store.setSurface('none');
        return;
      }
      // La 2e colonne de la matrice est la normale de la surface touchée.
      hitNormal.setFromMatrixColumn(hitMatrix, 1).normalize();
      hitPoint.setFromMatrixPosition(hitMatrix);
      if (hitNormal.y < HORIZONTAL_MIN_UP) {
        // Mur, face de meuble, plafond : on n'y pose pas un meuble.
        lastHit.current = null;
        if (reticle.current) reticle.current.visible = false;
        store.setSurface('wall');
        return;
      }
      floorLevel.current = Math.min(floorLevel.current, hitPoint.y);
      lastHit.current = { result: first, point: (lastHit.current?.point ?? new Vector3()).copy(hitPoint) };
      if (reticle.current) {
        reticle.current.position.copy(hitPoint);
        reticle.current.visible = !store.placed;
      }
      store.setSurface(hitPoint.y - floorLevel.current > RAISED_THRESHOLD ? 'raised' : 'floor');
    },
    'viewer',
    // Plans détectés, et points caractéristiques en attendant : le sol est trouvé plus vite.
    ['plane', 'point'],
  );

  // « Placer ici » : l'objet est posé sur le réticule, face tournée vers l'utilisateur.
  useEffect(() => {
    const hit = lastHit.current;
    if (placeRequest === 0 || !hit) return;
    const viewer = camera.getWorldPosition(new Vector3());
    position.current.copy(hit.point);
    yaw.current = Math.atan2(viewer.x - hit.point.x, viewer.z - hit.point.z);
    hasPosition.current = true;
    releaseAnchor();
    // Ancre WebXR : le système garde ce point accroché au monde réel, même s'il recale
    // sa carte de la pièce. Sans elle (fonction absente), l'objet reste à ses coordonnées.
    const request = hit.result.createAnchor?.();
    if (request) {
      request.then(
        (created) => {
          if (useArStore.getState().placed && !dragging.current) anchor.current = created;
          else created.delete();
        },
        () => undefined,
      );
    }
    useArStore.getState().setPlacement({ rotation: 0 });
    useArStore.getState().setPlaced(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeRequest]);

  // Pont pour les gestes : sol sous le doigt, position de l'objet, début et fin de glisser.
  useEffect(() => {
    const raycaster = new Raycaster();
    const plane = new Plane(new Vector3(0, 1, 0), 0);
    const target = new Vector3();
    const ndc = new Vector2();
    interaction = {
      groundPoint: (x, y) => {
        if (!hasPosition.current) return null;
        // Plan horizontal à la hauteur où l'objet est posé.
        plane.constant = -position.current.y;
        raycaster.setFromCamera(ndc.set(x, y), camera);
        const hit = raycaster.ray.intersectPlane(plane, target);
        if (!hit || hit.distanceTo(raycaster.ray.origin) > MAX_REACH) return null;
        return { x: hit.x, z: hit.z };
      },
      getPosition: () => ({ x: position.current.x, z: position.current.z }),
      setPosition: (x, z) => {
        position.current.x = x;
        position.current.z = z;
      },
      beginDrag: () => {
        dragging.current = true;
        // L'ancre tirerait l'objet vers son ancien emplacement : on la libère.
        releaseAnchor();
        anchorPending.current = false;
      },
      endDrag: () => {
        if (!dragging.current) return;
        dragging.current = false;
        anchorPending.current = true;
      },
    };
    return () => {
      interaction = null;
    };
  }, [camera]);

  // À chaque image : suivre l'ancre, ré-ancrer après un glisser, placer le groupe.
  useFrame((_state, _delta, frame: XRFrame | undefined) => {
    const referenceSpace = gl.xr.getReferenceSpace();
    if (frame && referenceSpace) {
      if (anchor.current && !dragging.current) {
        const pose = frame.getPose(anchor.current.anchorSpace, referenceSpace);
        if (pose) {
          const { x, y, z } = pose.transform.position;
          position.current.set(x, y, z);
        }
      } else if (anchorPending.current && hasPosition.current) {
        anchorPending.current = false;
        const { x, y, z } = position.current;
        frame.createAnchor?.(new XRRigidTransform({ x, y, z }), referenceSpace)?.then(
          (created) => {
            if (useArStore.getState().placed && !dragging.current && !anchor.current) anchor.current = created;
            else created.delete();
          },
          () => undefined,
        );
      }
    }
    rig.current?.position.copy(position.current);
  });

  /* ── Lumière : valeurs par défaut, remplacées par l'estimation de la pièce si disponible ── */
  const lights = useMemo(() => {
    const key = new DirectionalLight('#ffffff', 2);
    key.position.set(radius * 1.2, radius * 4 + 1, radius * 1.6);
    key.castShadow = profile.shadows;
    if (profile.shadows) {
      key.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.012;
      key.shadow.radius = 6;
      const reach = radius * 2.4;
      const shadowCamera = key.shadow.camera;
      shadowCamera.left = shadowCamera.bottom = -reach;
      shadowCamera.right = shadowCamera.top = reach;
      shadowCamera.near = 0.1;
      shadowCamera.far = radius * 10 + 4;
      shadowCamera.updateProjectionMatrix();
    }
    const sky = new HemisphereLight('#ffffff', '#8a7f72', 0.9);
    const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.32 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.001;
    floor.scale.setScalar(radius * 7.2);
    floor.receiveShadow = true;
    return { key, sky, floor };
  }, [profile.shadows, profile.shadowMapSize, radius]);

  useEffect(
    () => () => {
      lights.key.shadow.map?.dispose();
      lights.floor.geometry.dispose();
      (lights.floor.material as ShadowMaterial).dispose();
    },
    [lights],
  );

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
      lights.sky.visible = true;
      scene.environment = null;
    };
  }, [gl, scene, lights]);

  if (!subject) return null;
  return (
    <>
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

      {/* Groupe ancré : sa position est écrite à chaque image (ancre ou glisser). */}
      <group ref={rig} visible={placed}>
        <primitive object={lights.key} />
        <primitive object={lights.key.target} />
        <primitive object={lights.floor} />
        <group rotation={[0, yaw.current + rotation, 0]}>
          <PlacedObject doc={subject.doc} showDimensions={showDimensions} cameraFov={60} />
        </group>
      </group>
    </>
  );
}
