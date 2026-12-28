/**
 * Banc de rendu (outil de développement, hors build) : produit des images avec le VRAI
 * moteur de l'application — mêmes modèles procéduraux, mêmes matières PBR, mêmes cotes.
 * Sert aux maquettes de validation et aux visuels du README.
 *
 * Usage : ouvrir /tools/render-harness/ avec `npm run dev`, puis dans la console :
 *   await renderAll('http://localhost:5199/save')   // envoie chaque image en POST
 */
import '@fontsource-variable/host-grotesk';
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { computeBounds, getPrimitiveGeometry, type Bounds } from '@spacefit/core/geometry';
import type { MaterialSpec, PrimitiveShape, SceneDocument } from '@spacefit/core/scene';
import { findFinish, findProduct } from '@/features/catalog/data/products';
import { FurnitureBuilder } from '@/features/catalog/models/parts';
import { buildSceneObject } from '@/three/buildSceneObject';
import { buildDimensionLines } from '@/three/dimensions/buildDimensionLines';
import { getMaterial } from '@/three/materials/createMaterial';
import { getStudioEnvironment } from '@/three/stage/environment';
import { boundsRadius } from '@/three/stage/framing';
import { createStudioLighting } from '@/three/stage/lighting';

const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.setPixelRatio(1);
document.body.append(renderer.domElement);

/* ── Modèles de démonstration ─────────────────────────────────────────────────────────── */

const OAK: MaterialSpec = { preset: 'oak' };
const WALNUT: MaterialSpec = { preset: 'walnut' };

function product(id: string, finishId?: string): SceneDocument {
  const p = findProduct(id);
  if (!p) throw new Error(`Produit inconnu : ${id}`);
  return p.build(findFinish(p, finishId).materials);
}

/** Étagère cube 60 × 40 × 72 cm : le caisson « vidé » des maquettes du Studio. */
function shelf(legs = true): SceneDocument {
  const f = new FurnitureBuilder('demo-shelf', 'Étagère cube', { bois: OAK, pieds: { preset: 'blackMetal' } });
  const y = legs ? 12 : 0;
  const T = 1.8;
  f.block('Dessous', 'bois', [-30, 30], [y, y + T], [-20, 20]);
  f.block('Dessus', 'bois', [-30, 30], [y + 60 - T, y + 60], [-20, 20]);
  f.block('Côté gauche', 'bois', [-30, -30 + T], [y + T, y + 60 - T], [-20, 20]);
  f.block('Côté droit', 'bois', [30 - T, 30], [y + T, y + 60 - T], [-20, 20]);
  f.block('Fond', 'bois', [-30 + T, 30 - T], [y + T, y + 60 - T], [-20, -20 + T]);
  if (legs) {
    f.block('Tablette', 'bois', [-30 + T, 30 - T], [y + 29, y + 29 + T], [-20 + T, 19]);
    for (const [x, z] of [[-25, 15], [25, 15], [-25, -15], [25, -15]] as const) {
      f.leg('Pied', 'pieds', x, z, [0, 12], 1.4);
    }
  }
  return f.build();
}

function block(w: number, d: number, h: number, material: MaterialSpec): SceneDocument {
  const f = new FurnitureBuilder('demo-block', 'Bloc', { bois: material });
  f.block('Bloc', 'bois', [-w / 2, w / 2], [0, h], [-d / 2, d / 2]);
  return f.build();
}

/* ── Scènes ───────────────────────────────────────────────────────────────────────────── */

interface Placed {
  doc: SceneDocument;
  x?: number;
  z?: number;
  rotY?: number;
}

function part(shape: PrimitiveShape, material: MaterialSpec, position: [number, number, number]): Mesh {
  const mesh = new Mesh(getPrimitiveGeometry(shape), getMaterial(material));
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const box = (width: number, height: number, depth: number): PrimitiveShape => ({
  type: 'box',
  width,
  height,
  depth,
});

/** Parquet à lames (12 × 120 cm, pose à l'anglaise) dessiné sur une tuile de 1,2 m. */
function parquetMaterial(): MeshStandardMaterial {
  const SIZE = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponible');
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rows = 10;
  const rowHeight = SIZE / rows;
  for (let row = 0; row < rows; row += 1) {
    const joint = Math.floor(random() * SIZE);
    for (const [start, tone] of [[joint - SIZE, random()], [joint, random()]] as const) {
      const light = 53 + tone * 4;
      ctx.fillStyle = `hsl(${28 + tone * 3} ${34 + tone * 5}% ${light}%)`;
      ctx.fillRect(start, row * rowHeight, SIZE, rowHeight);
      // Fil du bois : fines stries longitudinales, plus quelques veines marquées.
      for (let i = 0; i < 70; i += 1) {
        const y = row * rowHeight + random() * rowHeight;
        ctx.strokeStyle = `hsl(27 40% ${light - 6 - random() * 14}% / ${0.1 + random() * 0.22})`;
        ctx.lineWidth = 0.6 + random() * 1.4;
        ctx.beginPath();
        ctx.moveTo(start, y);
        ctx.bezierCurveTo(start + SIZE * 0.3, y + (random() - 0.5) * 7, start + SIZE * 0.7, y + (random() - 0.5) * 7, start + SIZE, y);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgb(60 38 20 / 0.5)';
      ctx.fillRect(start, row * rowHeight, 2, rowHeight);
    }
    ctx.fillStyle = 'rgb(60 38 20 / 0.45)';
    ctx.fillRect(0, row * rowHeight, SIZE, 2);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(1 / 1.2, 1 / 1.2);
  map.anisotropy = 16;
  return new MeshStandardMaterial({ map, roughness: 0.42, metalness: 0 });
}

/** Pièce de vie réaliste : parquet, murs peints, plinthes, fenêtre, tapis, lampe, cadre. */
function buildRoom(): Group {
  const room = new Group();
  const white: MaterialSpec = { preset: 'lacquer', color: '#f6f3ee', roughness: 0.6 };
  const paint = new MeshStandardMaterial({ color: '#e7e1d6', roughness: 1 });
  const wall = (w: number, h: number, d: number, position: [number, number, number]) => {
    const mesh = new Mesh(getPrimitiveGeometry(box(w, h, d)), paint);
    mesh.position.set(...position);
    mesh.receiveShadow = true;
    return mesh;
  };

  const floor = new Mesh(getPrimitiveGeometry(box(12, 0.04, 12)), parquetMaterial());
  floor.position.set(0, -0.02, 2);
  floor.receiveShadow = true;
  room.add(floor);
  room.add(wall(12, 2.7, 0.1, [0, 1.35, -0.72]));
  room.add(wall(0.1, 2.7, 12, [-2.9, 1.35, 2]));
  room.add(wall(0.1, 2.7, 12, [4.7, 1.35, 2]));
  room.add(wall(12, 0.1, 12, [0, 2.75, 2]));
  room.add(part(box(12, 0.1, 0.016), white, [0, 0.05, -0.662]));
  room.add(part(box(0.016, 0.1, 12), white, [-2.842, 0.05, 2]));

  // Fenêtre : vitrage lumineux + menuiserie.
  const glass = new Mesh(new PlaneGeometry(1.3, 1.5), new MeshBasicMaterial({ color: '#f3f7fb' }));
  glass.position.set(1.95, 1.55, -0.668);
  room.add(glass);
  for (const [w, h, x, y] of [
    [1.42, 0.06, 1.95, 2.33],
    [1.42, 0.06, 1.95, 0.77],
    [0.06, 1.62, 1.27, 1.55],
    [0.06, 1.62, 2.63, 1.55],
    [0.04, 1.5, 1.95, 1.55],
  ] as const) {
    room.add(part(box(w, h, 0.05), white, [x, y, -0.65]));
  }
  room.add(part(box(1.56, 0.04, 0.16), white, [1.95, 0.75, -0.6]));

  // Tapis, lampadaire, cadre.
  room.add(part(box(2.9, 0.012, 1.9), { preset: 'linen', color: '#bdb5a6' }, [0, 0.006, 0.35]));
  room.add(part({ type: 'cylinder', radius: 0.14, height: 0.02 }, { preset: 'blackMetal' }, [-1.75, 0.01, -0.3]));
  room.add(part({ type: 'cylinder', radius: 0.012, height: 1.45 }, { preset: 'blackMetal' }, [-1.75, 0.74, -0.3]));
  room.add(
    part({ type: 'cylinder', radius: 0.2, radiusTop: 0.15, height: 0.28 }, { preset: 'linen', color: '#efe6d2' }, [-1.75, 1.58, -0.3]),
  );
  room.add(part(box(0.7, 0.9, 0.03), { preset: 'walnut' }, [-0.55, 1.62, -0.655]));
  room.add(part(box(0.6, 0.8, 0.032), { preset: 'lacquer', color: '#e9e2d3', roughness: 0.9 }, [-0.55, 1.62, -0.654]));
  room.add(part(box(0.3, 0.42, 0.034), { preset: 'lacquer', color: '#b96f52', roughness: 0.9 }, [-0.6, 1.58, -0.653]));
  return room;
}

function gizmo(center: Vector3, length: number): Group {
  const group = new Group();
  const axes: Array<[string, [number, number, number]]> = [
    ['#e0473a', [0, 0, -Math.PI / 2]],
    ['#3fa35c', [0, 0, 0]],
    ['#3b78e0', [Math.PI / 2, 0, 0]],
  ];
  for (const [color, rotation] of axes) {
    const material = new MeshBasicMaterial({ color, depthTest: false, toneMapped: false });
    const arm = new Group();
    const shaft = new Mesh(new CylinderGeometry(length * 0.018, length * 0.018, length, 12), material);
    shaft.position.y = length / 2;
    const tip = new Mesh(new ConeGeometry(length * 0.06, length * 0.2, 16), material);
    tip.position.y = length * 1.08;
    shaft.renderOrder = tip.renderOrder = 30;
    arm.add(shaft, tip);
    arm.rotation.set(...rotation);
    group.add(arm);
  }
  group.position.copy(center);
  return group;
}

export interface ShotSpec {
  name: string;
  width: number;
  height: number;
  items: Placed[];
  mode: 'studio' | 'room';
  /** Azimut caméra en degrés (0 = face). */
  azimuth?: number;
  elevation?: number;
  fov?: number;
  /** Multiplicateur de distance (1 = objet cadré plein cadre). */
  zoom?: number;
  /** Décale le point visé verticalement (m) pour placer l'objet plus haut ou plus bas. */
  lookDown?: number;
  dimensions?: boolean;
  gizmo?: boolean;
  grid?: boolean;
  /** Caméra explicite (position et point visé, en mètres) : prime sur azimut/zoom. */
  camera?: { position: [number, number, number]; target: [number, number, number] };
  extras?: (scene: Scene, bounds: Bounds) => void;
  jpeg?: boolean;
}

function mergeBounds(all: Bounds[]): Bounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const b of all) {
    for (let i = 0; i < 3; i += 1) {
      min[i] = Math.min(min[i] ?? 0, b.min[i] ?? 0);
      max[i] = Math.max(max[i] ?? 0, b.max[i] ?? 0);
    }
  }
  const [x0 = 0, y0 = 0, z0 = 0] = min;
  const [x1 = 0, y1 = 0, z1 = 0] = max;
  return {
    min: [x0, y0, z0],
    max: [x1, y1, z1],
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    size: { width: x1 - x0, depth: z1 - z0, height: y1 - y0 },
  };
}

export async function renderShot(spec: ShotSpec): Promise<Blob> {
  const { width, height, azimuth = 30, elevation = 16, fov = 30, zoom = 1.15, lookDown = 0 } = spec;
  renderer.setSize(width, height, false);
  renderer.toneMappingExposure = spec.mode === 'room' ? 0.8 : 1.05;
  const scene = new Scene();
  scene.environment = getStudioEnvironment(renderer);
  scene.environmentIntensity = spec.mode === 'room' ? 0.4 : 0.85;

  const disposables: Array<() => void> = [];
  const allBounds: Bounds[] = [];
  for (const item of spec.items) {
    const object = buildSceneObject(item.doc);
    object.position.set(item.x ?? 0, 0, item.z ?? 0);
    object.rotation.y = item.rotY ?? 0;
    scene.add(object);
    const b = computeBounds(item.doc);
    const dx = item.x ?? 0;
    const dz = item.z ?? 0;
    allBounds.push({
      ...b,
      min: [b.min[0] + dx, b.min[1], b.min[2] + dz],
      max: [b.max[0] + dx, b.max[1], b.max[2] + dz],
      center: [b.center[0] + dx, b.center[1], b.center[2] + dz],
    });
  }
  const bounds = allBounds.length > 0 ? mergeBounds(allBounds) : mergeBounds([{ min: [-1, 0, -0.5], max: [1, 0.8, 0.5], center: [0, 0.4, 0], size: { width: 2, depth: 1, height: 0.8 } }]);
  const radius = boundsRadius(bounds);

  if (spec.mode === 'studio') {
    const lighting = createStudioLighting(radius, { shadowMapSize: 4096 });
    scene.add(...lighting.objects);
    disposables.push(lighting.dispose);
  } else {
    scene.add(buildRoom());
    const sun = new DirectionalLight('#fff0d8', 2.3);
    sun.position.set(4.2, 3.4, 1.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const c = sun.shadow.camera;
    c.left = c.bottom = -5;
    c.right = c.top = 5;
    c.near = 0.1;
    c.far = 16;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.015;
    sun.shadow.radius = 6;
    scene.add(sun, new HemisphereLight('#eef3ff', '#a98a66', 0.55));
  }

  if (spec.grid) {
    const grid = new GridHelper(6, 60, '#0e0e0e', '#0e0e0e');
    const material = grid.material as MeshBasicMaterial;
    material.transparent = true;
    material.opacity = spec.mode === 'room' ? 0.55 : 0.12;
    grid.position.y = 0.002;
    scene.add(grid);
  }
  if (spec.dimensions) {
    const lines = buildDimensionLines(bounds, { cameraFov: fov, labelScreenHeight: 26 / height * (height > 900 ? 1.6 : 1) });
    scene.add(lines.object);
    disposables.push(lines.dispose);
  }
  if (spec.gizmo) scene.add(gizmo(new Vector3(...bounds.center), radius * 0.55));
  spec.extras?.(scene, bounds);

  const camera = new PerspectiveCamera(fov, width / height, 0.05, 60);
  const target = new Vector3(bounds.center[0], bounds.center[1] - lookDown, bounds.center[2]);
  const vFov = (fov * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const distance = (radius * zoom) / Math.sin(Math.min(vFov, hFov) / 2);
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  camera.position.set(
    target.x + distance * Math.sin(az) * Math.cos(el),
    target.y + distance * Math.sin(el),
    target.z + distance * Math.cos(az) * Math.cos(el),
  );
  camera.lookAt(target);
  if (spec.camera) {
    camera.position.set(...spec.camera.position);
    camera.lookAt(new Vector3(...spec.camera.target));
  }

  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  for (const dispose of disposables) dispose();

  return new Promise((resolve, reject) => {
    renderer.domElement.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('toBlob a échoué'))),
      spec.jpeg ? 'image/jpeg' : 'image/png',
      0.9,
    );
  });
}

/* ── Liste des visuels ────────────────────────────────────────────────────────────────── */

function cutPlane(scene: Scene): void {
  const plane = new Mesh(
    new PlaneGeometry(0.62, 0.36),
    new MeshBasicMaterial({ color: '#c8683f', transparent: true, opacity: 0.38, side: DoubleSide, depthWrite: false }),
  );
  plane.rotation.y = Math.PI / 2;
  plane.position.set(0.12, 0.03, 0);
  scene.add(plane);
}

function a4Sheet(scene: Scene): void {
  const sheet = new Mesh(new PlaneGeometry(0.21, 0.297), new MeshBasicMaterial({ color: '#ffffff' }));
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(-0.2, 0.004, 1.8);
  scene.add(sheet as Object3D);
}

// Téléphone tenu à 1,5 m de haut, à environ 3 m du meuble ; on vise bas pour laisser
// la place à l'interface en bas d'écran.
const PHONE = { width: 780, height: 1688, mode: 'room', fov: 58, jpeg: true } as const;
const phoneCam = (x: number, z = 6.0): NonNullable<ShotSpec['camera']> => ({ position: [x, 1.5, z], target: [0, -1.05, 0] });
const WIDE = { width: 1052, height: 632, mode: 'room', fov: 40, jpeg: true, zoom: 1.35, elevation: 12 } as const;
const sofa = () => [{ doc: product('canape-aalto', 'boucle-terracotta') }];

export const SHOTS: ShotSpec[] = [
  { name: 'studio-shelf.png', width: 924, height: 1512, mode: 'studio', items: [{ doc: shelf() }], azimuth: 34, elevation: 20, zoom: 1.4, dimensions: true, gizmo: true, grid: true },
  { name: 'studio-shelf-mobile.png', width: 728, height: 524, mode: 'studio', items: [{ doc: shelf() }], azimuth: 34, elevation: 20, zoom: 1.25, dimensions: true, gizmo: true, grid: true },
  { name: 'tool-cut.png', width: 636, height: 340, mode: 'studio', items: [{ doc: block(80, 40, 4, OAK) }], azimuth: 32, elevation: 26, zoom: 1.2, extras: cutPlane },
  { name: 'tool-hollow.png', width: 636, height: 340, mode: 'studio', items: [{ doc: block(60, 40, 60, OAK), x: -0.5 }, { doc: shelf(false), x: 0.5 }], azimuth: 24, elevation: 20, zoom: 1.02 },
  { name: 'tool-attach.png', width: 636, height: 340, mode: 'studio', items: [{ doc: block(60, 40, 60, OAK), x: -0.3 }, { doc: block(60, 40, 40, WALNUT), x: 0.3 }], azimuth: 30, elevation: 22, zoom: 1.1 },
  { ...PHONE, name: 'ar-empty.jpg', items: [], camera: phoneCam(0.5) },
  { ...PHONE, name: 'ar-sofa.jpg', items: sofa(), camera: phoneCam(0.9), dimensions: true },
  { ...PHONE, name: 'ar-table.jpg', items: [{ doc: product('table-basse-galet'), z: 0.7 }], camera: { position: [0.6, 1.45, 3.1], target: [0, -0.75, 0.6] }, grid: true, extras: a4Sheet },
  { ...PHONE, name: 'capture-sofa.jpg', items: sofa(), camera: phoneCam(-0.7) },
  { ...WIDE, name: 'sheet-front.jpg', items: sofa(), azimuth: 0, dimensions: true },
  { ...WIDE, name: 'sheet-left.jpg', items: sofa(), azimuth: -35, dimensions: true },
  { ...WIDE, name: 'sheet-right.jpg', items: sofa(), azimuth: 35, dimensions: true },
  { ...WIDE, name: 'sheet-profile.jpg', items: sofa(), azimuth: 78, dimensions: true },
  { ...WIDE, name: 'gallery-slate.jpg', items: [{ doc: product('canape-aalto', 'lin-ardoise') }], azimuth: 12 },
  // Visuels des maquettes du lot 2 (verdict d'encombrement, fiche de débit, modèles réglables).
  { name: 'lot2-sofa.png', width: 1100, height: 760, mode: 'studio', items: sofa(), azimuth: 28, elevation: 16, zoom: 1.12, dimensions: true },
  { name: 'lot2-shelf.png', width: 900, height: 900, mode: 'studio', items: [{ doc: shelf() }], azimuth: 32, elevation: 18, zoom: 1.2, dimensions: true },
  { name: 'lot2-bookcase.png', width: 1000, height: 1100, mode: 'studio', items: [{ doc: product('bibliotheque-trame') }], azimuth: 26, elevation: 12, zoom: 1.12, dimensions: true },
  { ...WIDE, name: 'gallery-table.jpg', items: [{ doc: product('table-basse-galet'), z: 0.5 }], azimuth: 25, zoom: 2.4 },
];

/** Rend tous les visuels et les envoie en POST à `saveUrl?name=…` (ou les télécharge). */
export async function renderAll(saveUrl?: string, only?: string): Promise<string[]> {
  await document.fonts.load('600 44px "Host Grotesk Variable"');
  const done: string[] = [];
  for (const spec of SHOTS) {
    if (only && !spec.name.includes(only)) continue;
    const blob = await renderShot(spec);
    if (saveUrl) {
      await fetch(`${saveUrl}?name=${encodeURIComponent(spec.name)}`, { method: 'POST', body: blob });
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = spec.name;
      link.click();
    }
    done.push(`${spec.name} ${Math.round(blob.size / 1024)} ko`);
  }
  return done;
}

/**
 * Vignettes du catalogue (première finition de chaque produit), en WebP transparent.
 * À relancer après toute modification d'un modèle ou d'une matière, puis copier les
 * fichiers dans `src/features/catalog/thumbnails/` : l'accueil les affiche sans charger
 * le moteur 3D.
 */
export async function renderCatalogThumbnails(saveUrl: string): Promise<string[]> {
  const { PRODUCTS } = await import('@/features/catalog/data/products');
  const { renderDocumentCanvas } = await import('@/three/thumbnails');
  const done: string[] = [];
  for (const product of PRODUCTS) {
    const canvas = renderDocumentCanvas(product.build(product.finishes[0].materials));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!blob) throw new Error(`Vignette impossible : ${product.id}`);
    await fetch(`${saveUrl}?name=${encodeURIComponent(`${product.id}.webp`)}`, { method: 'POST', body: blob });
    done.push(`${product.id}.webp ${Math.round(blob.size / 1024)} ko`);
  }
  return done;
}

Object.assign(window, { renderAll, renderShot, renderCatalogThumbnails, SHOTS });
