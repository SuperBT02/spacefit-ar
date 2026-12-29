import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import type { LibraryMaterialPresetId, MaterialPreset } from '@spacefit/core/scene';
import { albedoGamma, LIBRARY_PATTERNS, type Px } from './libraryPatterns';
import { getTextureSize } from './proceduralTextures';

/** Les trois cartes d'une matière de la bibliothèque. Partagées : jamais de `dispose()` ailleurs qu'ici. */
export interface LibraryTextures {
  map: Texture;
  /** Carte de normales (OpenGL) : contrairement au relief « bump », elle passe dans l'export USDZ. */
  normalMap: Texture;
  roughnessMap: Texture;
}

const cache = new Map<string, LibraryTextures | null>();

/* ── Textures scannées (CC0, voir scans/LICENCES.md) ──────────────────────────────────── */

const SCAN_URLS = import.meta.glob<string>('./scans/*/*.webp', { eager: true, query: '?url', import: 'default' });
const pending = new Set<Promise<unknown>>();
const listeners = new Set<() => void>();

/** Prévient quand une texture scannée vient d'arriver : la vue doit se redessiner. */
export function onLibraryTextureLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Attend les textures scannées en cours de chargement (vignettes, exports, captures). */
export async function libraryTexturesReady(): Promise<void> {
  while (pending.size > 0) await Promise.allSettled([...pending]);
}

function configure<T extends Texture>(texture: T, preset: MaterialPreset, srgb: boolean): T {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  texture.anisotropy = 8;
  // UV en mètres (voir core/geometry) → `repeat` = nombre de motifs par mètre.
  texture.repeat.set(1 / preset.textureScale, 1 / preset.textureScale);
  return texture;
}

function loadScan(preset: MaterialPreset, size: number): LibraryTextures | null {
  // Deux tailles préparées hors ligne : 512 px (téléphone) et 1024 px (gros plan).
  const folder = size >= 1024 ? 1024 : 512;
  const loader = new TextureLoader();
  const load = (name: string, srgb: boolean): Texture | null => {
    const url = SCAN_URLS[`./scans/${folder}/${preset.id}.${name}.webp`];
    if (!url) return null;
    const task = loader.loadAsync(url);
    const texture = configure(loader.load(url), preset, srgb);
    const settled = task.then(
      () => listeners.forEach((listener) => listener()),
      () => undefined,
    );
    pending.add(settled);
    void settled.finally(() => pending.delete(settled));
    return texture;
  };
  const map = load('color', true);
  const normalMap = load('normal', false);
  const roughnessMap = load('rough', false);
  return map && normalMap && roughnessMap ? { map, normalMap, roughnessMap } : null;
}

/* ── Textures générées ────────────────────────────────────────────────────────────────── */

function bake(preset: MaterialPreset, size: number): LibraryTextures | null {
  const factory = LIBRARY_PATTERNS[preset.id as LibraryMaterialPresetId];
  if (!factory) return null;
  const pattern = factory(preset);
  const gamma = albedoGamma(preset);

  const canvases = [0, 1, 2].map(() => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  });
  const contexts = canvases.map((canvas) => canvas.getContext('2d'));
  const [colorCtx, normalCtx, roughCtx] = contexts;
  const [colorCanvas, normalCanvas, roughCanvas] = canvases;
  if (!colorCtx || !normalCtx || !roughCtx || !colorCanvas || !normalCanvas || !roughCanvas) {
    throw new Error('Canvas 2D indisponible : impossible de générer les textures.');
  }
  const color = colorCtx.createImageData(size, size);
  const normal = normalCtx.createImageData(size, size);
  const rough = roughCtx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const px: Px = { r: 0, g: 0, b: 0, h: 0, ro: 0 };
  const byte = (value: number) => Math.min(255, Math.max(0, value) ** gamma * 255);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // `flipY` : la ligne 0 du canvas est le haut de la texture (v = 1).
      pattern(x / size, 1 - y / size, px);
      const k = (y * size + x) * 4;
      color.data[k] = byte(px.r);
      color.data[k + 1] = byte(px.g);
      color.data[k + 2] = byte(px.b);
      color.data[k + 3] = 255;
      const r = Math.min(255, Math.max(10, px.ro * 255));
      rough.data[k] = r;
      rough.data[k + 1] = r;
      rough.data[k + 2] = r;
      rough.data[k + 3] = 255;
      height[y * size + x] = px.h;
    }
  }

  // Relief → normales : hauteur réelle (mm) rapportée à la taille réelle d'un texel.
  const slope = (((preset.relief ?? 0) / 1000) / (preset.textureScale / size)) * 0.5;
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * slope;
      const dy = (at(x, y - 1) - at(x, y + 1)) * slope;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const k = (y * size + x) * 4;
      normal.data[k] = (-dx * inv * 0.5 + 0.5) * 255;
      normal.data[k + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      normal.data[k + 2] = (inv * 0.5 + 0.5) * 255;
      normal.data[k + 3] = 255;
    }
  }
  colorCtx.putImageData(color, 0, 0);
  normalCtx.putImageData(normal, 0, 0);
  roughCtx.putImageData(rough, 0, 0);

  return {
    map: configure(new CanvasTexture(colorCanvas), preset, true),
    normalMap: configure(new CanvasTexture(normalCanvas), preset, false),
    roughnessMap: configure(new CanvasTexture(roughCanvas), preset, false),
  };
}

/** Textures d'une matière de la bibliothèque (créées une fois par taille) ; `null` = surface unie. */
export function getLibraryTextures(preset: MaterialPreset): LibraryTextures | null {
  const size = getTextureSize();
  const key = `${preset.id}@${size}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const textures = preset.source === 'scan' ? loadScan(preset, size) : preset.source === 'generated' ? bake(preset, size) : null;
  cache.set(key, textures);
  return textures;
}

/** Libère toutes les textures de la bibliothèque (changement de qualité). */
export function disposeLibraryTextures(): void {
  for (const textures of cache.values()) {
    textures?.map.dispose();
    textures?.normalMap.dispose();
    textures?.roughnessMap.dispose();
  }
  cache.clear();
}
