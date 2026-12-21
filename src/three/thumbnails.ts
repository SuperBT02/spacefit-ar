import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { computeExactBounds } from '@/core/csg';
import type { SceneDocument } from '@/core/scene';
import { buildSceneObject } from './buildSceneObject';
import { getStudioEnvironment } from './stage/environment';
import { boundsRadius, frameBounds } from './stage/framing';
import { createStudioLighting } from './stage/lighting';

const WIDTH = 800;
const HEIGHT = 600;

let renderer: WebGLRenderer | null = null;
const cache = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

function getRenderer(): WebGLRenderer {
  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
  }
  return renderer;
}

/** Rend un document en PNG transparent (800 × 600) — sans cache, pour les créations. */
export function renderDocumentImage(doc: SceneDocument): Promise<Blob> {
  const gl = getRenderer();
  const bounds = computeExactBounds(doc);
  const scene = new Scene();
  scene.environment = getStudioEnvironment(gl);
  const lighting = createStudioLighting(boundsRadius(bounds), { shadowMapSize: 1024 });
  scene.environmentIntensity = lighting.environmentIntensity;
  scene.add(buildSceneObject(doc), ...lighting.objects);

  const camera = new PerspectiveCamera(30, WIDTH / HEIGHT);
  frameBounds(camera, bounds, 32, 16, 1.06);

  gl.setClearColor(0x000000, 0);
  gl.render(scene, camera);
  lighting.dispose();

  return new Promise((resolve, reject) => {
    gl.domElement.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Échec de la génération de la vignette.'));
    }, 'image/png');
  });
}

/**
 * Vignette d'un document, rendue hors écran par un unique contexte WebGL partagé
 * (une grille de 10 `<Canvas>` épuiserait les contextes du navigateur sur mobile).
 * Les rendus sont mis en file d'attente et mémorisés par `key`.
 */
export function getThumbnail(key: string, createDocument: () => SceneDocument): Promise<string> {
  let pending = cache.get(key);
  if (!pending) {
    pending = queue.then(
      () =>
        new Promise<string>((resolve, reject) => {
          // Un rendu par tâche : la grille reste réactive pendant la génération. `setTimeout`
          // plutôt que `requestAnimationFrame`, qui est suspendu dans un onglet en arrière-plan.
          setTimeout(() => renderDocumentImage(createDocument()).then((blob) => resolve(URL.createObjectURL(blob)), reject), 0);
        }),
    );
    queue = pending.catch(() => undefined);
    cache.set(key, pending);
  }
  return pending;
}
