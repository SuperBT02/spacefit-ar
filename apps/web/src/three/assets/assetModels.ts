import { Mesh, type BufferGeometry, type Material, type Object3D, type Texture } from 'three';
import { applyWorldScaleUV } from '@spacefit/core/geometry';

/**
 * Modèles des fichiers importés (cible saas). Contrairement aux géométries procédurales, ce
 * sont des fichiers d'un atelier, parfois lourds : ils passent par un cache BORNÉ, et tout ce
 * qui en sort est libéré strictement (CLAUDE.md, « Conventions 3D »).
 *
 * Clé du cache : l'empreinte SHA-256 du modèle web, celle que porte le nœud `asset`. Les
 * octets reçus sont vérifiés contre l'empreinte annoncée avant d'être lus : ce qui s'affiche
 * est exactement ce qui a été converti, puis approuvé.
 */

export interface AssetPartGeometry {
  /** Identifiant de la pièce dans le modèle (`part-0`…), clé des matières choisies. */
  id: string;
  /** Géométrie en mètres, dans le repère du modèle : centré en X et Z, posé à y = 0. */
  geometry: BufferGeometry;
}

export interface AssetModel {
  parts: AssetPartGeometry[];
  triangles: number;
  /** Mémoire occupée par les attributs, en octets : c'est elle que le cache borne. */
  bytes: number;
}

export type AssetModelKind = 'web' | 'mobile';

/** Lien signé de courte durée vers un modèle, et l'empreinte que ses octets doivent avoir. */
export type AssetFileSource = (assetId: string, kind: AssetModelKind) => Promise<{ url: string; sha256: string | null }>;

export class AssetModelError extends Error {
  constructor(readonly reason: 'unavailable' | 'network' | 'tampered' | 'unreadable') {
    super(reason);
    this.name = 'AssetModelError';
  }
}

/** Plafond du cache : au-delà, les modèles les plus anciennement utilisés sont libérés. */
const MAX_BYTES = 160 * 1024 * 1024;
const MAX_MODELS = 12;

const cache = new Map<string, AssetModel>();
const loading = new Map<string, Promise<AssetModel>>();
const failed = new Map<string, AssetModelError>();
const listeners = new Set<() => void>();
let version = 0;
let source: AssetFileSource | null = null;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** Abonnement pour `useSyncExternalStore` : change à chaque modèle chargé, libéré ou en échec. */
export function subscribeAssetModels(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getAssetModelsVersion = (): number => version;

/**
 * Indique où lire les modèles : l'API de l'atelier, ou celle du client invité à un projet.
 * Sans source (démo), un fichier importé s'affiche par sa boîte englobante.
 */
export function setAssetFileSource(next: AssetFileSource | null): void {
  source = next;
  failed.clear();
  notify();
}

export const hasAssetFileSource = (): boolean => source !== null;

/** Modèle déjà en mémoire, ou `undefined`. Le remet en tête de l'ordre d'éviction. */
export function getAssetModel(sha256: string): AssetModel | undefined {
  const model = cache.get(sha256);
  if (model) {
    cache.delete(sha256);
    cache.set(sha256, model);
  }
  return model;
}

export const getAssetModelError = (sha256: string): AssetModelError | undefined => failed.get(sha256);

function release(model: AssetModel): void {
  for (const part of model.parts) part.geometry.dispose();
}

function evict(): void {
  let total = 0;
  for (const model of cache.values()) total += model.bytes;
  for (const [key, model] of cache) {
    if (cache.size <= 1 || (total <= MAX_BYTES && cache.size <= MAX_MODELS)) break;
    cache.delete(key);
    total -= model.bytes;
    // Libération stricte. Une scène qui afficherait encore ce modèle le renverrait au GPU au
    // rendu suivant : rien ne casse, mais la mémoire est rendue dès que plus rien ne le montre.
    release(model);
  }
}

/** Vide le cache et libère toute la mémoire (changement d'atelier, déconnexion). */
export function clearAssetModels(): void {
  for (const model of cache.values()) release(model);
  cache.clear();
  failed.clear();
  notify();
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value && typeof value === 'object' && (value as Texture).isTexture) (value as Texture).dispose();
  }
  material.dispose();
}

/**
 * Lit un GLB sorti de notre convertisseur et n'en garde que les géométries, une par pièce,
 * transformations appliquées. Matières et textures du fichier sont libérées aussitôt : celles
 * qui s'affichent sont choisies par l'artisan (EF-23).
 */
export async function parseAssetModel(bytes: ArrayBuffer): Promise<AssetModel> {
  let scene: Object3D;
  try {
    // Chargé à la demande : la démo, qui n'a aucun fichier importé, n'embarque pas ce lecteur.
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    scene = (await new GLTFLoader().parseAsync(bytes, '')).scene;
  } catch {
    throw new AssetModelError('unreadable');
  }
  scene.updateMatrixWorld(true);
  const parts: AssetPartGeometry[] = [];
  let triangles = 0;
  let size = 0;
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const original = object.geometry as BufferGeometry;
    // Projection des UV par triangle : sommets non partagés, comme les primitives du Studio.
    const geometry = original.index ? original.toNonIndexed() : original.clone();
    original.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) disposeMaterial(material as Material);
    geometry.applyMatrix4(object.matrixWorld);
    geometry.clearGroups();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const box = geometry.boundingBox;
    const extent = box ? [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z] : [1, 0, 0];
    const longest = extent.indexOf(Math.max(...extent));
    // UV en mètres, fil du bois le long de la plus grande cote de la pièce.
    applyWorldScaleUV(geometry, longest === 1 ? 1 : longest === 2 ? 2 : 0);
    const position = geometry.getAttribute('position');
    triangles += position.count / 3;
    for (const attribute of Object.values(geometry.attributes)) size += attribute.array.byteLength;
    // Le nœud glTF porte l'identifiant de la pièce ; trimesh nomme le maillage de la même façon.
    parts.push({ id: object.name || object.parent?.name || `part-${parts.length}`, geometry });
  });
  if (parts.length === 0) throw new AssetModelError('unreadable');
  parts.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return { parts, triangles, bytes: size };
}

export interface AssetRef {
  assetId: string;
  /** Empreinte du modèle web : identité du modèle dans le cache. */
  sha256: string;
}

/** Sur un téléphone, on lit le modèle allégé : 150 000 triangles au plus. */
const prefersMobile = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse) and (max-width: 900px)').matches;

async function fetchModel(ref: AssetRef, kind: AssetModelKind): Promise<AssetModel> {
  if (!source) throw new AssetModelError('unavailable');
  let link: { url: string; sha256: string | null };
  let bytes: ArrayBuffer;
  try {
    link = await source(ref.assetId, kind);
    const response = await fetch(link.url);
    if (!response.ok) throw new Error(String(response.status));
    bytes = await response.arrayBuffer();
  } catch {
    throw new AssetModelError('network');
  }
  // Le modèle web doit avoir l'empreinte que porte le document ; le modèle téléphone, celle
  // que l'API annonce pour lui. Des octets qui ne correspondent pas ne sont jamais affichés.
  const expected = kind === 'web' ? ref.sha256 : link.sha256;
  if (kind === 'web' && link.sha256 !== null && link.sha256 !== ref.sha256) throw new AssetModelError('tampered');
  if (expected === null || (await sha256Hex(bytes)) !== expected) throw new AssetModelError('tampered');
  return parseAssetModel(bytes);
}

/** Charge un modèle une seule fois, quel que soit le nombre de vues qui le demandent. */
export function loadAssetModel(ref: AssetRef): Promise<AssetModel> {
  const ready = getAssetModel(ref.sha256);
  if (ready) return Promise.resolve(ready);
  const pending = loading.get(ref.sha256);
  if (pending) return pending;
  const known = failed.get(ref.sha256);
  if (known) return Promise.reject(known);

  const task = (prefersMobile() ? fetchModel(ref, 'mobile').catch(() => fetchModel(ref, 'web')) : fetchModel(ref, 'web')).then(
    (model) => {
      cache.set(ref.sha256, model);
      evict();
      return model;
    },
    (cause: unknown) => {
      const error = cause instanceof AssetModelError ? cause : new AssetModelError('unreadable');
      failed.set(ref.sha256, error);
      throw error;
    },
  );
  loading.set(ref.sha256, task);
  void task
    .catch(() => undefined)
    .finally(() => {
      loading.delete(ref.sha256);
      notify();
    });
  return task;
}

/** Retire un modèle du cache et le libère (aperçu d'analyse qu'on quitte). */
export function removeAssetModel(sha256: string): void {
  const model = cache.get(sha256);
  if (!model) return;
  cache.delete(sha256);
  release(model);
  notify();
}

/** Place directement un modèle dans le cache (aperçu d'analyse, tests). */
export function putAssetModel(sha256: string, model: AssetModel): void {
  const previous = cache.get(sha256);
  if (previous && previous !== model) release(previous);
  cache.set(sha256, model);
  evict();
  notify();
}
