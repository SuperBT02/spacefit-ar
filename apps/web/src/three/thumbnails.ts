import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { computeExactBounds } from '@spacefit/core/csg';
import type { SceneDocument } from '@spacefit/core/scene';
import type { DisplayUnit } from '@spacefit/core/units';
import { ensureAssetModels } from './assets/useAssetModels';
import { buildSceneObject } from './buildSceneObject';
import { ensureMaterialTextures } from './materials/createMaterial';
import { buildDimensionLines } from './dimensions/buildDimensionLines';
import type { AmbianceId } from './stage/ambiances';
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

export interface ViewOptions {
  width?: number;
  height?: number;
  /** Azimut de la caméra en degrés (0 = face, positif = côté droit de l'objet). */
  azimuth?: number;
  elevation?: number;
  /** Affiche les cotes L × P × H dans le rendu. */
  dimensions?: boolean;
  unit?: DisplayUnit;
  ambiance?: AmbianceId;
}

/**
 * Rend une vue d'un document dans le canvas hors écran PARTAGÉ (fond transparent) et le
 * renvoie : l'appelant doit le copier aussitôt (`drawImage`), avant le rendu suivant.
 */
export function renderDocumentCanvas(doc: SceneDocument, options: ViewOptions = {}): HTMLCanvasElement {
  const { width = WIDTH, height = HEIGHT, azimuth = 32, elevation = 16, dimensions = false, unit = 'cm', ambiance = 'studio' } = options;
  const gl = getRenderer();
  gl.setSize(width, height, false);
  const bounds = computeExactBounds(doc);
  const scene = new Scene();
  scene.environment = getStudioEnvironment(gl);
  const lighting = createStudioLighting(boundsRadius(bounds), { shadowMapSize: 2048, ambiance });
  scene.environmentIntensity = lighting.environmentIntensity;
  scene.add(buildSceneObject(doc), ...lighting.objects);

  const camera = new PerspectiveCamera(30, width / height);
  const lines = dimensions ? buildDimensionLines(bounds, { unit, cameraFov: 30, labelScreenHeight: 0.05 }) : null;
  if (lines) scene.add(lines.object);
  frameBounds(camera, bounds, azimuth, elevation, dimensions ? 1.32 : 1.06);

  gl.setClearColor(0x000000, 0);
  gl.render(scene, camera);
  lighting.dispose();
  lines?.dispose();
  return gl.domElement;
}

/** Rend un document en PNG transparent (800 × 600) — sans cache, pour les créations. */
export function renderDocumentImage(doc: SceneDocument): Promise<Blob> {
  const canvas = renderDocumentCanvas(doc);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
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
          setTimeout(() => {
            const doc = createDocument();
            // Un fichier importé est attendu avant le rendu ; s'il n'arrive pas, sa boîte le remplace.
            ensureAssetModels(doc)
              .then(() => ensureMaterialTextures(doc))
              .then(() => renderDocumentImage(doc))
              .then((blob) => resolve(URL.createObjectURL(blob)), reject);
          }, 0);
        }),
    );
    queue = pending.catch(() => undefined);
    cache.set(key, pending);
  }
  return pending;
}
