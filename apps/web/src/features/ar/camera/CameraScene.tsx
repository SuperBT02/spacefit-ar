import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShadowMaterial,
  type Group,
  type LineBasicMaterial,
  type PerspectiveCamera,
} from 'three';
import { getStudioEnvironment } from '@/three/stage/environment';
import { useQuality } from '@/three/stage/useQuality';
import { useArStore } from '../arStore';
import { collidingItems } from '../overlap';
import { FootprintMarker, footprintRadius, PlacedObject } from '../PlacedObject';

/** Format A4 (m) : référence au sol pour vérifier l'échelle. */
const A4 = { width: 0.21, height: 0.297 };

/**
 * Scène du mode Caméra Live : une caméra virtuelle calée sur le téléphone (hauteur,
 * inclinaison, champ de vision) regarde un sol à y = 0 ; l'objet y est posé à l'échelle 1:1.
 * L'éclairage suit la lumière estimée dans l'image caméra.
 */
export function CameraScene() {
  const subject = useArStore((state) => state.subject);
  const placement = useArStore((state) => state.placement);
  const others = useArStore((state) => state.others);
  const calibration = useArStore((state) => state.calibration);
  const showDimensions = useArStore((state) => state.showDimensions);
  const showGrid = useArStore((state) => state.showGrid);
  const showReference = useArStore((state) => state.showReference);
  const light = useArStore((state) => state.light);
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const scene = useThree((state) => state.scene);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const { profile } = useQuality();
  const objectRef = useRef<Group>(null);
  const aspect = useThree((state) => state.size.width / Math.max(1, state.size.height));

  // À l'ouverture (ou si la vue change de forme), l'objet est replacé pour tenir dans le cadre.
  useEffect(() => {
    const store = useArStore.getState();
    store.setViewAspect(aspect);
    store.resetPlacement();
  }, [aspect]);

  // Caméra virtuelle : le lacet (gyroscope) est appliqué par la page via `camera.rotation.y`.
  useEffect(() => {
    camera.rotation.order = 'YXZ';
    camera.position.set(0, calibration.height, 0);
    camera.rotation.x = -MathUtils.degToRad(calibration.pitch);
    camera.fov = calibration.fov;
    camera.near = 0.05;
    camera.far = 60;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, calibration, invalidate]);

  const radius = subject ? Math.max(footprintRadius(subject.doc), 0.4) : 1;
  // Portée des ombres : le meuble manipulé et tous ceux posés autour de lui.
  const sceneReach = useMemo(() => {
    let reach = radius;
    for (const item of others) {
      const distance = Math.hypot(item.placement.x - placement.x, item.placement.z - placement.z);
      reach = Math.max(reach, distance + Math.hypot(item.subject.size.width, item.subject.size.depth) / 2);
    }
    return reach;
  }, [others, placement.x, placement.z, radius]);
  const colliding = useMemo(() => collidingItems(subject, placement, others).length > 0, [subject, placement, others]);

  /* ── Lumière : une clé zénithale, un ciel teinté par la pièce, des reflets d'environnement ── */
  const lights = useMemo(() => {
    const key = new DirectionalLight('#ffffff', 2);
    key.castShadow = profile.shadows;
    if (profile.shadows) {
      key.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.012;
      key.shadow.radius = 6;
    }
    const sky = new HemisphereLight('#ffffff', '#8a7f72', 0.8);
    const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.3 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.raycast = () => {};
    return { key, sky, floor };
  }, [profile.shadows, profile.shadowMapSize]);

  useEffect(
    () => () => {
      lights.key.shadow.map?.dispose();
      lights.floor.geometry.dispose();
      (lights.floor.material as ShadowMaterial).dispose();
    },
    [lights],
  );

  // La lumière suit l'objet (ombre toujours nette) et la pièce réelle (intensité, teinte).
  useEffect(() => {
    const { key, sky, floor } = lights;
    const tint = new Color(light.color);
    key.color.copy(tint);
    key.intensity = 1.7 * light.intensity;
    key.position.set(placement.x + sceneReach * 1.2, sceneReach * 4 + 1, placement.z + sceneReach * 1.6);
    key.target.position.set(placement.x, 0, placement.z);
    key.target.updateMatrixWorld();
    const reach = sceneReach * 2.4;
    const shadowCamera = key.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -reach;
    shadowCamera.right = shadowCamera.top = reach;
    shadowCamera.near = 0.1;
    shadowCamera.far = sceneReach * 10 + 4;
    shadowCamera.updateProjectionMatrix();
    sky.color.copy(tint);
    sky.intensity = 0.6 * light.intensity;
    floor.position.set(placement.x, 0.001, placement.z);
    floor.scale.setScalar(reach * 3);
    (floor.material as ShadowMaterial).opacity = 0.18 + 0.14 * Math.min(1, light.intensity);
    scene.environment = getStudioEnvironment(gl);
    scene.environmentIntensity = 0.55 * light.intensity;
    invalidate();
  }, [lights, light, placement.x, placement.z, sceneReach, scene, gl, invalidate]);

  useEffect(
    () => () => {
      scene.environment = null;
    },
    [scene],
  );

  /* ── Aides au sol : grille métrique et feuille A4 ───────────────────────────────── */
  const grid = useMemo(() => {
    const helper = new GridHelper(12, 24, '#ffffff', '#ffffff');
    const material = helper.material as LineBasicMaterial;
    material.transparent = true;
    material.opacity = 0.5;
    material.depthWrite = false;
    helper.position.y = 0.002;
    return helper;
  }, []);
  const reference = useMemo(() => {
    const sheet = new Mesh(
      new PlaneGeometry(A4.width, A4.height),
      new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }),
    );
    sheet.rotation.x = -Math.PI / 2;
    return sheet;
  }, []);
  useEffect(
    () => () => {
      grid.geometry.dispose();
      (grid.material as LineBasicMaterial).dispose();
      reference.geometry.dispose();
      (reference.material as MeshBasicMaterial).dispose();
    },
    [grid, reference],
  );

  useEffect(() => invalidate(), [placement, others, showDimensions, showGrid, showReference, subject, invalidate]);

  if (!subject) return null;
  return (
    <>
      <primitive object={lights.key} />
      <primitive object={lights.key.target} />
      <primitive object={lights.sky} />
      <primitive object={lights.floor} />
      {showGrid && <primitive object={grid} />}
      {showReference && (
        // Posée devant l'objet, côté caméra : on y superpose une vraie feuille A4.
        <primitive object={reference} position={[placement.x, 0.004, placement.z + radius + 0.35]} />
      )}
      {/* Les autres meubles de la scène : posés, sans cotes. Un toucher leur rend la main. */}
      {others.map((item) => (
        <group key={item.id} position={[item.placement.x, 0, item.placement.z]} rotation={[0, item.placement.rotation, 0]}>
          <PlacedObject doc={item.subject.doc} showDimensions={false} cameraFov={calibration.fov} />
        </group>
      ))}
      <group ref={objectRef} position={[placement.x, 0, placement.z]} rotation={[0, placement.rotation, 0]}>
        <PlacedObject doc={subject.doc} showDimensions={showDimensions} cameraFov={calibration.fov} />
        {colliding && <FootprintMarker width={subject.size.width} depth={subject.size.depth} />}
      </group>
    </>
  );
}
