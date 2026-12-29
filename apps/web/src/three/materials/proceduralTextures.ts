import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three';
import type { MaterialPresetId } from '@spacefit/core/scene';
import { createTileableNoise } from './noise';

/**
 * Textures PBR 100 % procédurales (aucune image externe).
 * Chaque texture ne code que la LUMINANCE (0..1) du motif : la teinte est portée par
 * `material.color`, ce qui permet de recolorer n'importe quelle matière sans la régénérer.
 * `u` court le long du fil (axe U), toutes les fonctions sont périodiques sur [0, 1].
 */
type Pattern = (u: number, v: number) => number;

const TAU = Math.PI * 2;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

function woodPattern(seed: number, contrast: number): Pattern {
  const noise = createTileableNoise(seed);
  return (u, v) => {
    // Cernes : bandes étirées dans le sens du fil, ondulées par un bruit basse fréquence.
    const warp = noise.fbm(u, v, 2, 5, 3);
    const rings = 0.5 + 0.5 * Math.sin(TAU * (v * 8 + warp * 2.4));
    // Fibres fines + pores sombres.
    const fibres = noise.fbm(u, v, 6, 160, 2);
    const pores = noise.sample(u * 48, v * 256, 48, 256);
    const tone = noise.fbm(u, v, 1, 3, 2);
    return clamp01(
      1 - contrast * (0.2 * rings * rings + 0.44 * fibres + 0.32 * tone) - (pores > 0.86 ? 0.07 : 0),
    );
  };
}

function concretePattern(seed: number): Pattern {
  const noise = createTileableNoise(seed);
  return (u, v) => {
    const clouds = noise.fbm(u, v, 3, 3, 5);
    const trowel = noise.fbm(u, v, 2, 9, 3);
    const grit = noise.sample(u * 220, v * 220, 220, 220);
    return clamp01(0.96 - 0.2 * clouds - 0.08 * trowel - (grit > 0.93 ? 0.09 : 0));
  };
}

function marblePattern(seed: number): Pattern {
  const noise = createTileableNoise(seed);
  return (u, v) => {
    // Veines : crêtes d'un bruit fractal étiré (« ridged noise ») — elles se ramifient
    // et s'estompent comme les fissures minérales, sans jamais former de motif régulier.
    const ridge = (value: number, sharpness: number) => (1 - Math.abs(2 * value - 1)) ** sharpness;
    const primary = ridge(noise.fbm(u, v, 2, 4, 5), 26);
    const secondary = ridge(noise.fbm(v, u, 5, 3, 4), 40);
    // Les veines n'apparaissent que par plages : un masque basse fréquence les fait vivre.
    const mask = clamp01(noise.fbm(u, v, 2, 2, 2) * 2.2 - 0.55);
    const haze = noise.fbm(u, v, 3, 3, 4);
    return clamp01(1 - (0.38 * primary + 0.14 * secondary) * mask - 0.06 * haze);
  };
}

function brushedPattern(seed: number): Pattern {
  const noise = createTileableNoise(seed);
  return (u, v) => {
    const streaks = noise.sample(u * 3, v * 256, 3, 256);
    const fine = noise.sample(u * 12, v * 256, 12, 256);
    return clamp01(0.98 - 0.16 * streaks - 0.08 * fine);
  };
}

function powderCoatPattern(seed: number): Pattern {
  const noise = createTileableNoise(seed);
  return (u, v) => clamp01(0.96 - 0.22 * noise.fbm(u, v, 64, 64, 2));
}

function bouclePattern(seed: number): Pattern {
  const noise = createTileableNoise(seed);
  return (u, v) => {
    // Bouclettes : on déforme le domaine puis on seuille doucement un bruit moyenne fréquence.
    const wx = noise.fbm(u, v, 10, 10, 2);
    const wy = noise.fbm(v, u, 10, 10, 2);
    const curls = noise.sample((u + wx * 0.06) * 30, (v + wy * 0.06) * 30, 30, 30);
    const fuzz = noise.sample(u * 128, v * 128, 128, 128);
    const curl = Math.abs(curls - 0.5) * 2;
    return clamp01(0.62 + 0.3 * curl + 0.1 * fuzz);
  };
}

function linenPattern(seed: number): Pattern {
  const noise = createTileableNoise(seed);
  const threads = 56;
  return (u, v) => {
    const warpThread = 0.5 + 0.5 * Math.sin(TAU * threads * u);
    const weftThread = 0.5 + 0.5 * Math.sin(TAU * threads * v);
    // Armure toile : un fil sur deux passe dessus, en quinconce.
    const over = (Math.floor(u * threads) + Math.floor(v * threads)) % 2 === 0;
    const weave = over ? warpThread : weftThread;
    const slub = noise.fbm(u, v, 4, 40, 2) * 0.5 + noise.fbm(u, v, 40, 4, 2) * 0.5;
    return clamp01(0.7 + 0.2 * weave + 0.14 * (slub - 0.5));
  };
}

const PATTERNS: Partial<Record<MaterialPresetId, () => Pattern>> = {
  // Les dix matières d'origine. Celles de la bibliothèque sont dans `libraryTextures.ts`.
  oak: () => woodPattern(11, 0.32),
  walnut: () => woodPattern(29, 0.5),
  concrete: () => concretePattern(3),
  marble: () => marblePattern(17),
  brushedSteel: () => brushedPattern(5),
  blackMetal: () => powderCoatPattern(41),
  boucle: () => bouclePattern(23),
  linen: () => linenPattern(31),
};

let TEXTURE_SIZE = 512;

export const getTextureSize = (): number => TEXTURE_SIZE;

/** Règle la définition des textures (qualité de rendu) ; `true` si elle a changé. */
export function setTextureSize(size: number): boolean {
  if (size === TEXTURE_SIZE) return false;
  TEXTURE_SIZE = size;
  for (const textures of textureCache.values()) {
    textures?.map.dispose();
    textures?.bumpMap.dispose();
  }
  textureCache.clear();
  return true;
}

export interface PresetTextures {
  /** Luminance du motif, à multiplier par la couleur de la matière. */
  map: CanvasTexture;
  /** Même motif interprété comme relief. */
  bumpMap: CanvasTexture;
}

const textureCache = new Map<MaterialPresetId, PresetTextures | null>();

/** Textures d'un preset (générées une seule fois puis partagées) ; `null` = matière unie. */
export function getPresetTextures(preset: MaterialPresetId): PresetTextures | null {
  const cached = textureCache.get(preset);
  if (cached !== undefined) return cached;

  const createPattern = PATTERNS[preset];
  const textures = createPattern ? renderTextures(createPattern()) : null;
  textureCache.set(preset, textures);
  return textures;
}

function renderTextures(pattern: Pattern): PresetTextures {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D indisponible : impossible de générer les textures.');

  const image = context.createImageData(TEXTURE_SIZE, TEXTURE_SIZE);
  for (let y = 0; y < TEXTURE_SIZE; y += 1) {
    for (let x = 0; x < TEXTURE_SIZE; x += 1) {
      const value = Math.round(pattern(x / TEXTURE_SIZE, y / TEXTURE_SIZE) * 255);
      const offset = (y * TEXTURE_SIZE + x) * 4;
      image.data[offset] = value;
      image.data[offset + 1] = value;
      image.data[offset + 2] = value;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);

  const configure = (texture: CanvasTexture, colorSpace: typeof SRGBColorSpace | typeof NoColorSpace) => {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.colorSpace = colorSpace;
    texture.anisotropy = 8;
    return texture;
  };

  return {
    map: configure(new CanvasTexture(canvas), SRGBColorSpace),
    bumpMap: configure(new CanvasTexture(canvas), NoColorSpace),
  };
}
