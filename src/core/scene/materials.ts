import type { MaterialPresetId, MaterialSpec } from './types';

export type MaterialFamily = 'Bois' | 'Minéral' | 'Métal' | 'Textile' | 'Verre' | 'Laque';

export interface MaterialPreset {
  id: MaterialPresetId;
  label: string;
  family: MaterialFamily;
  /** Couleur de base (`#rrggbb`) — la texture procédurale ne porte que la luminance. */
  color: string;
  roughness: number;
  metalness: number;
  /** Opacité < 1 → matière translucide (verre). */
  opacity: number;
  /** Taille réelle d'un motif de texture, en mètres. */
  textureScale: number;
  /** Intensité du relief (bump) ; 0 = aucun. */
  bump: number;
}

/** Bibliothèque de matières PBR procédurales — aucune image externe. */
export const MATERIAL_PRESETS: Record<MaterialPresetId, MaterialPreset> = {
  oak: {
    id: 'oak',
    label: 'Chêne clair',
    family: 'Bois',
    color: '#d6b78c',
    roughness: 0.62,
    metalness: 0,
    opacity: 1,
    textureScale: 0.7,
    bump: 0.35,
  },
  walnut: {
    id: 'walnut',
    label: 'Noyer',
    family: 'Bois',
    color: '#7b5236',
    roughness: 0.55,
    metalness: 0,
    opacity: 1,
    textureScale: 0.7,
    bump: 0.35,
  },
  concrete: {
    id: 'concrete',
    label: 'Béton ciré',
    family: 'Minéral',
    color: '#b3b1ab',
    roughness: 0.78,
    metalness: 0,
    opacity: 1,
    textureScale: 1.2,
    bump: 0.25,
  },
  marble: {
    id: 'marble',
    label: 'Marbre blanc',
    family: 'Minéral',
    color: '#f1efea',
    roughness: 0.22,
    metalness: 0,
    opacity: 1,
    textureScale: 1.4,
    bump: 0,
  },
  brushedSteel: {
    id: 'brushedSteel',
    label: 'Acier brossé',
    family: 'Métal',
    color: '#c7cace',
    roughness: 0.38,
    metalness: 1,
    opacity: 1,
    textureScale: 0.5,
    bump: 0.08,
  },
  blackMetal: {
    id: 'blackMetal',
    label: 'Métal noir mat',
    family: 'Métal',
    color: '#232426',
    roughness: 0.6,
    metalness: 0.85,
    opacity: 1,
    textureScale: 0.25,
    bump: 0.12,
  },
  boucle: {
    id: 'boucle',
    label: 'Tissu bouclé',
    family: 'Textile',
    color: '#e9e3d8',
    roughness: 0.96,
    metalness: 0,
    opacity: 1,
    textureScale: 0.22,
    bump: 1.6,
  },
  linen: {
    id: 'linen',
    label: 'Lin tissé',
    family: 'Textile',
    color: '#b9b3a6',
    roughness: 0.9,
    metalness: 0,
    opacity: 1,
    textureScale: 0.16,
    bump: 0.8,
  },
  tintedGlass: {
    id: 'tintedGlass',
    label: 'Verre teinté',
    family: 'Verre',
    color: '#7d9aa0',
    roughness: 0.06,
    metalness: 0,
    opacity: 0.38,
    textureScale: 1,
    bump: 0,
  },
  lacquer: {
    id: 'lacquer',
    label: 'Laque mate',
    family: 'Laque',
    color: '#f2f0ec',
    roughness: 0.48,
    metalness: 0,
    opacity: 1,
    textureScale: 1,
    bump: 0,
  },
};

export const MATERIAL_PRESET_LIST: readonly MaterialPreset[] = Object.values(MATERIAL_PRESETS);

export interface ResolvedMaterial extends MaterialPreset {
  preset: MaterialPresetId;
}

/** Fusionne un `MaterialSpec` avec les valeurs par défaut de son preset. */
export function resolveMaterial(spec: MaterialSpec): ResolvedMaterial {
  const preset = MATERIAL_PRESETS[spec.preset];
  return {
    ...preset,
    preset: spec.preset,
    color: spec.color ?? preset.color,
    roughness: spec.roughness ?? preset.roughness,
    metalness: spec.metalness ?? preset.metalness,
  };
}

/** Clé stable pour mettre en cache une matière résolue. */
export function materialKey(spec: MaterialSpec): string {
  const r = resolveMaterial(spec);
  return `${r.preset}|${r.color}|${r.roughness}|${r.metalness}`;
}
