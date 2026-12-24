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
  Quaternion,
  Raycaster,
  ShadowMaterial,
  Vector2,
  Vector3,
  type Group,
} from 'three';
import { XREstimatedLight } from 'three/addons/webxr/XREstimatedLight.js';
import { getStudioEnvironment } from '@/three/stage/environment';
import { useQuality } from '@/three/stage/useQuality';
import { usePrefsStore } from '@/stores/prefsStore';
import { useArStore, type ScanHint } from '../arStore';
import { collidingItems, itemAt } from '../overlap';
import { ContactShadow, FootprintMarker, footprintRadius, PlacedObject } from '../PlacedObject';
import { createDepthOccluder } from './depthOccluder';
import { captureXrPhoto, disposeXrPhoto } from './xrPhoto';

/** Conteneur de l'interface superposée à la caméra pendant la session (DOM overlay). */
const overlayRoot = typeof document === 'undefined' ? undefined : document.createElement('div');

/**
 * Session WebXR `immersive-ar` (Chrome Android + ARCore). Les entrées manettes / mains
 * sont désactivées : l'objet se pilote par l'interface superposée (DOM overlay).
 *
 * ATTENTION : `customSessionInit` REMPLACE entièrement la demande de session construite
 * par la librairie. Il doit donc tout lister : `local-floor` (repère au sol), `hit-test`
 * (détection des surfaces) et `dom-overlay` (interface). En option — la session démarre
 * même si le téléphone les refuse — : `light-estimation` (éclairer l'objet comme la pièce),
 * `anchors` (ancrage contre la dérive), `depth-sensing` (occlusion par les objets réels) et
 * `camera-access` (image caméra, pour la photo composite).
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
    optionalFeatures: ['light-estimation', 'anchors', 'depth-sensing', 'camera-access'],
    // Profondeur lue côté processeur : le seul mode garanti sur téléphone. Three.js ne gère
    // lui-même que le mode GPU des casques ; l'occlusion est faite par `depthOccluder`.
    depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    ...(overlayRoot && { domOverlay: { root: overlayRoot } }),
  },
});

/* ── Photo ────────────────────────────────────────────────────────────────────────────── */

let photoRequest: { resolve: (photo: HTMLCanvasElement) => void; reject: (error: Error) => void } | null = null;

/**
 * Demande la photo composite de la prochaine image AR (image caméra + meubles). Résolue
 * par la scène, pendant le rendu ; rejetée si la session ne donne pas accès à la caméra.
 */
export function requestXrPhoto(): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    photoRequest?.reject(new Error('Capture remplacée par une nouvelle demande.'));
    const request = { resolve, reject };
    photoRequest = request;
    setTimeout(() => {
      if (photoRequest !== request) return;
      photoRequest = null;
      reject(new Error('La session AR n’a rendu aucune image.'));
    }, 3000);
  });
}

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
  /** Toucher bref sur un autre meuble posé : il devient le meuble manipulé. */
  const tap = useRef<{ id: string; x: number; y: number } | null>(null);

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
      const { subject, placement, others } = useArStore.getState();
      const onActive = point && subject ? itemAt([{ id: 'actif', subject, placement: { ...placement, x: position.x, z: position.z } }], point.x, point.z) !== null : false;
      const other = point && !onActive ? itemAt(others, point.x, point.z) : null;
      tap.current = other ? { id: other.id, x: event.clientX, y: event.clientY } : null;
      gesture.current = point && !other ? { offsetX: position.x - point.x, offsetZ: position.z - point.z } : null;
      if (point && !other) interaction.beginDrag();
    } else {
      tap.current = null;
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
    const candidate = tap.current;
    tap.current = null;
    if (candidate && event.type === 'pointerup' && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) < 12) {
      useArStore.getState().selectItem(candidate.id);
    }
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
  const placement = useArStore((state) => state.placement);
  const others = useArStore((state) => state.others);
  const activeId = useArStore((state) => state.activeId);
  const occlusionWanted = usePrefsStore((state) => state.arOcclusion);
  const occlusionGranted = useArStore((state) => state.xr.occlusion);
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
  const hasPosition = useRef(false);
  /** Suivi du geste de scan, pour adapter la consigne à ce qui bloque. */
  const scan = useRef({ searching: 0, fast: 0, high: 0, since: 0, started: false, last: new Quaternion(), current: new Quaternion(), forward: new Vector3() });
  const occluder = useMemo(createDepthOccluder, []);
  const occlusionFailed = useRef(false);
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

  // Une nouvelle session repart du mode « viser le sol », avec ce que le navigateur accorde.
  useEffect(() => {
    const store = useArStore.getState();
    const features = gl.xr.getSession()?.enabledFeatures ?? [];
    store.setPlaced(false);
    store.setScanHint('searching');
    store.setXrSupport({ anchors: features.includes('anchors'), photo: features.includes('camera-access'), occlusion: features.includes('depth-sensing') });
    return () => {
      releaseAnchor();
      photoRequest?.reject(new Error('Session AR terminée.'));
      photoRequest = null;
      disposeXrPhoto();
      const state = useArStore.getState();
      state.setPlaced(false);
      state.setSurface('none');
      state.setXrSupport({ anchors: false, photo: false, occlusion: false });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => occluder.dispose(), [occluder]);

  // Changement de meuble manipulé (ajout, sélection, retrait) : la scène reprend sa position
  // enregistrée, ou repasse en visée s'il vient d'être ajouté.
  useEffect(() => {
    const state = useArStore.getState();
    releaseAnchor();
    if (state.placed) {
      position.current.set(state.placement.x, state.placement.y, state.placement.z);
      hasPosition.current = true;
      anchorPending.current = true;
    } else {
      hasPosition.current = false;
      anchorPending.current = false;
    }
  }, [activeId]);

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
    const yaw = Math.atan2(viewer.x - hit.point.x, viewer.z - hit.point.z);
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
    // La position est aussi notée dans le magasin : elle sert au chevauchement entre meubles
    // et permet de retrouver l'objet à sa place quand on lui rend la main.
    useArStore.getState().setPlacement({ x: hit.point.x, y: hit.point.y, z: hit.point.z, rotation: yaw });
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
        useArStore.getState().setPlacement({ x: position.current.x, z: position.current.z });
      },
    };
    return () => {
      interaction = null;
    };
  }, [camera]);

  // À chaque image : suivre l'ancre, ré-ancrer après un glisser, placer le groupe ; puis
  // guidage du scan, occlusion et photo éventuelle.
  useFrame((_state, delta, frame: XRFrame | undefined) => {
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

      const viewerPose = frame.getViewerPose(referenceSpace) ?? null;
      updateScanHint(viewerPose, delta);
      updateOcclusion(frame, viewerPose);

      if (photoRequest) {
        const request = photoRequest;
        photoRequest = null;
        try {
          if (!viewerPose) throw new Error('Suivi de la position perdu.');
          rig.current?.position.copy(position.current);
          request.resolve(captureXrPhoto(gl, scene, viewerPose));
        } catch (error) {
          request.reject(error instanceof Error ? error : new Error(String(error)));
        }
      }
    }
    rig.current?.position.copy(position.current);
  });

  /** Tant que le sol n'est pas trouvé, cherche ce qui gêne : vitesse, visée, suivi perdu. */
  const updateScanHint = (pose: XRViewerPose | null, delta: number) => {
    const store = useArStore.getState();
    if (store.placed) return;
    const state = scan.current;
    let hint: ScanHint = 'searching';
    if (!pose || pose.emulatedPosition) {
      hint = 'tracking-lost';
    } else {
      const { x, y, z, w } = pose.transform.orientation;
      state.current.set(x, y, z, w);
      const speed = state.started && delta > 0 ? state.last.angleTo(state.current) / delta : 0;
      state.last.copy(state.current);
      state.started = true;
      // Plus de 80° par seconde pendant un tiers de seconde : le suivi décroche.
      state.fast = speed > 1.4 ? state.fast + delta : Math.max(0, state.fast - delta * 2);
      // Regard à moins de 12° sous l'horizon : le sol n'est pas dans l'image.
      state.forward.set(0, 0, -1).applyQuaternion(state.current);
      state.high = state.forward.y > -0.2 ? state.high + delta : 0;
      state.searching = store.surface === 'none' ? state.searching + delta : 0;
      if (state.fast > 0.35) hint = 'too-fast';
      else if (state.high > 1.2) hint = 'aim-lower';
      else if (state.searching > 7) hint = 'stalled';
    }
    // Quatre mises à jour par seconde suffisent : la consigne ne doit pas clignoter.
    state.since += delta;
    if (state.since >= 0.25) {
      state.since = 0;
      store.setScanHint(hint);
    }
  };

  /** Carte de profondeur de l'image en cours → masque d'occlusion, si l'option est active. */
  const updateOcclusion = (frame: XRFrame, pose: XRViewerPose | null) => {
    let active = false;
    if (occlusionWanted && occlusionGranted && !occlusionFailed.current && pose) {
      try {
        const [view] = pose.views;
        const info = view ? frame.getDepthInformation(view) : null;
        const session = gl.xr.getSession();
        const [viewCamera] = gl.xr.getCamera().cameras;
        if (info && session) {
          occluder.update(info, viewCamera.viewport, session.renderState.depthNear, session.renderState.depthFar, session.depthDataFormat);
          active = true;
        }
      } catch (error) {
        // Fonction absente ou refusée en cours de route : on y renonce pour la session.
        console.warn('Occlusion par la profondeur indisponible :', error);
        occlusionFailed.current = true;
        useArStore.getState().setXrSupport({ occlusion: false });
      }
    }
    occluder.mesh.visible = active;
  };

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

  const colliding = placed && collidingItems(subject, placement, others).length > 0;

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
        <group rotation={[0, rotation, 0]}>
          <PlacedObject doc={subject.doc} showDimensions={showDimensions} cameraFov={60} />
          {colliding && <FootprintMarker width={subject.size.width} depth={subject.size.depth} />}
        </group>
      </group>

      {/* Les autres meubles posés : à leurs coordonnées, avec une ombre de contact. */}
      {others.map((item) => (
        <group key={item.id} position={[item.placement.x, item.placement.y, item.placement.z]} rotation={[0, item.placement.rotation, 0]}>
          <PlacedObject doc={item.subject.doc} showDimensions={false} cameraFov={60} />
          <ContactShadow width={item.subject.size.width} depth={item.subject.size.depth} />
        </group>
      ))}

      <primitive object={occluder.mesh} />
    </>
  );
}
