/**
 * Profils de qualité graphique. Module sans dépendance au moteur 3D : il peut être importé
 * par l'interface (réglages) sans charger Three.js.
 */
export type QualityLevel = 'low' | 'medium' | 'high';
export type QualityPreset = 'auto' | QualityLevel;

/** Réglages de rendu effectifs, dérivés du préréglage et des options de l'utilisateur. */
export interface QualityProfile {
  level: QualityLevel;
  /** Densité de pixels maximale (1 = pas de suréchantillonnage Retina). */
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Côté des textures procédurales (px). */
  textureSize: number;
  /** Nombre de facettes des formes rondes. */
  radialSegments: number;
  antialias: boolean;
}

const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: { level: 'low', maxDpr: 1, shadows: false, shadowMapSize: 512, textureSize: 256, radialSegments: 20, antialias: false },
  medium: { level: 'medium', maxDpr: 1.5, shadows: true, shadowMapSize: 1024, textureSize: 512, radialSegments: 32, antialias: true },
  high: { level: 'high', maxDpr: 2, shadows: true, shadowMapSize: 2048, textureSize: 1024, radialSegments: 48, antialias: true },
};

export const QUALITY_LABELS: Record<QualityPreset, string> = {
  auto: 'Auto',
  low: 'Éco',
  medium: 'Moyen',
  high: 'Haut',
};

interface NavigatorHints {
  deviceMemory?: number;
}

/** Estime la puissance de l'appareil (cœurs, mémoire, écran tactile) pour le mode Auto. */
export function detectQualityLevel(): QualityLevel {
  if (typeof navigator === 'undefined') return 'medium';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & NavigatorHints).deviceMemory ?? 4;
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (cores <= 4 || memory <= 2) return touch ? 'low' : 'medium';
  if (cores >= 8 && memory >= 8 && !touch) return 'high';
  return 'medium';
}

export interface QualityOverrides {
  /** `null` : suit le préréglage. */
  shadows: boolean | null;
  detailedTextures: boolean | null;
  retina: boolean | null;
}

export function resolveQuality(preset: QualityPreset, overrides: QualityOverrides): QualityProfile {
  const base = PROFILES[preset === 'auto' ? detectQualityLevel() : preset];
  return {
    ...base,
    shadows: overrides.shadows ?? base.shadows,
    textureSize: overrides.detailedTextures === null ? base.textureSize : overrides.detailedTextures ? Math.max(base.textureSize, 512) : 256,
    maxDpr: overrides.retina === null ? base.maxDpr : overrides.retina ? Math.max(2, base.maxDpr) : 1,
  };
}
