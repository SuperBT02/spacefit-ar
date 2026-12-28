import { Camera, ExternalTexture, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, type WebGLRenderer } from 'three';

/**
 * Photo en AR native (Chrome Android, fonction WebXR « camera-access »).
 *
 * Pendant une session AR, le navigateur affiche lui-même l'image de la caméra : la page ne
 * la voit pas, et une simple copie du canvas ne donnerait que le meuble sur fond vide. Avec
 * « camera-access », la session prête la texture de l'image caméra. On la dessine alors dans
 * le tampon du canvas (inutilisé pendant la session), on rend le meuble par-dessus avec la
 * caméra de la vue, et on copie le résultat : la photo composite, comme en mode caméra.
 *
 * Non vérifiable sur ordinateur : à tester sur un téléphone compatible.
 */

/** Vue WebXR exposant l'image caméra (module « raw camera access », absent des types). */
interface CameraView {
  camera: object;
}

interface CameraBinding {
  getCameraImage: (camera: object) => WebGLTexture | null;
}

const hasCamera = (view: object): view is CameraView => 'camera' in view && typeof view.camera === 'object' && view.camera !== null;
const hasCameraImage = (binding: object): binding is CameraBinding => 'getCameraImage' in binding && typeof binding.getCameraImage === 'function';

export class XrPhotoUnavailableError extends Error {
  constructor() {
    super('Le navigateur ne donne pas accès à l’image de la caméra pendant la session AR.');
    this.name = 'XrPhotoUnavailableError';
  }
}

interface Backdrop {
  scene: Scene;
  camera: Camera;
  texture: ExternalTexture;
  dispose: () => void;
}

let backdrop: Backdrop | null = null;

/** Quadrilatère plein écran qui recopie l'image caméra telle quelle (déjà en sRGB). */
function getBackdrop(): Backdrop {
  if (!backdrop) {
    const texture = new ExternalTexture();
    const material = new ShaderMaterial({
      uniforms: { map: { value: texture } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const geometry = new PlaneGeometry(2, 2);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new Scene();
    scene.add(mesh);
    backdrop = {
      scene,
      camera: new Camera(),
      texture,
      dispose: () => {
        geometry.dispose();
        material.dispose();
        texture.dispose();
      },
    };
  }
  return backdrop;
}

export function disposeXrPhoto(): void {
  backdrop?.dispose();
  backdrop = null;
}

const photoCamera = new PerspectiveCamera();
photoCamera.matrixAutoUpdate = false;
photoCamera.matrixWorldAutoUpdate = false;

/**
 * Compose la photo de l'image AR en cours. À appeler pendant le rendu d'une image WebXR
 * (dans `useFrame`), avant le rendu normal de la scène.
 * @throws XrPhotoUnavailableError si la session n'a pas obtenu l'accès à l'image caméra.
 */
export function captureXrPhoto(gl: WebGLRenderer, scene: Scene, pose: XRViewerPose): HTMLCanvasElement {
  const [view] = pose.views;
  const binding: object | null = gl.xr.getBinding();
  if (!view || !hasCamera(view) || !binding || !hasCameraImage(binding)) throw new XrPhotoUnavailableError();
  const image = binding.getCameraImage(view.camera);
  if (!image) throw new XrPhotoUnavailableError();

  const [viewCamera] = gl.xr.getCamera().cameras;
  // La caméra de la vue, figée : mêmes projection et position que l'image affichée.
  photoCamera.projectionMatrix.copy(viewCamera.projectionMatrix);
  photoCamera.projectionMatrixInverse.copy(viewCamera.projectionMatrixInverse);
  photoCamera.matrixWorld.copy(viewCamera.matrixWorld);
  photoCamera.matrixWorldInverse.copy(viewCamera.matrixWorldInverse);

  const { scene: backdropScene, camera: backdropCamera, texture } = getBackdrop();
  texture.sourceTexture = image;
  texture.needsUpdate = true;

  const previousTarget = gl.getRenderTarget();
  const previousAutoClear = gl.autoClear;
  const previousXr = gl.xr.enabled;
  try {
    // Hors du circuit XR : on dessine dans le tampon du canvas, à la définition de la vue.
    gl.xr.enabled = false;
    gl.setRenderTarget(null);
    gl.autoClear = false;
    gl.clear();
    gl.render(backdropScene, backdropCamera);
    gl.clearDepth();
    gl.render(scene, photoCamera);

    const photo = document.createElement('canvas');
    photo.width = gl.domElement.width;
    photo.height = gl.domElement.height;
    const context = photo.getContext('2d');
    if (!context) throw new Error('Canvas 2D indisponible : capture impossible.');
    context.drawImage(gl.domElement, 0, 0);
    return photo;
  } finally {
    gl.autoClear = previousAutoClear;
    gl.xr.enabled = previousXr;
    gl.setRenderTarget(previousTarget);
  }
}
