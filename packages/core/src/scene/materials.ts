import type { LegacyMaterialPresetId, LibraryMaterialPresetId, MaterialFinishId, MaterialPresetId, MaterialSpec } from './types';

export type MaterialFamily = 'Bois' | 'Minéral' | 'Métal' | 'Textile' | 'Verre' | 'Laque';

/**
 * Version de la bibliothèque. Elle augmente quand le rendu d'une matière existante change,
 * pour qu'une version figée puisse dire avec quel rendu elle a été approuvée.
 */
export const MATERIAL_LIBRARY_VERSION = 1;

export interface MaterialPreset {
  id: MaterialPresetId;
  label: string;
  family: MaterialFamily;
  /**
   * Couleur de base (`#rrggbb`). Matières d'origine et matières teintables : la texture ne
   * porte que la nuance, cette couleur la teinte. Autres matières : couleur de la pastille.
   */
  color: string;
  roughness: number;
  metalness: number;
  /** Opacité < 1 → matière translucide (verre). */
  opacity: number;
  /** Taille réelle d'un motif de texture, en mètres. */
  textureScale: number;
  /** Intensité du relief (bump) des matières d'origine ; 0 = aucun. */
  bump: number;
  /** Une phrase pour l'artisan : usage, aspect. */
  note?: string;
  /**
   * Origine du rendu. Absent : matière d'origine. `generated` : textures calculées par le
   * moteur. `scan` : texture scannée sous licence CC0 (voir `three/materials/scans/LICENCES.md`).
   * `plain` : surface unie, sans texture.
   */
  source?: 'generated' | 'scan' | 'plain';
  /** La teinte se choisit librement (tissu, laque, acier thermolaqué). */
  tintable?: boolean;
  /** Amplitude du relief, en millimètres (matières générées). */
  relief?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  /** Velouté des fibres (tissus). */
  sheen?: number;
  sheenRoughness?: number;
  /** Reflet étiré des métaux brossés. */
  anisotropy?: number;
}

/** Bibliothèque de matières PBR procédurales — aucune image externe. */
const LEGACY_PRESETS: Record<LegacyMaterialPresetId, MaterialPreset> = {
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

type Extra = Partial<Omit<MaterialPreset, 'id' | 'label' | 'family' | 'color'>>;

const preset = (id: LibraryMaterialPresetId, label: string, family: MaterialFamily, color: string, note: string, extra: Extra): MaterialPreset => ({
  id,
  label,
  family,
  color,
  note,
  roughness: 0.6,
  metalness: 0,
  opacity: 1,
  textureScale: 1,
  bump: 0,
  source: 'generated',
  ...extra,
});

const wood = (id: LibraryMaterialPresetId, label: string, color: string, note: string, extra: Extra = {}): MaterialPreset =>
  preset(id, label, 'Bois', color, note, { textureScale: 0.9, relief: 0.07, ...extra });
const stone = (id: LibraryMaterialPresetId, label: string, color: string, note: string, extra: Extra = {}): MaterialPreset =>
  preset(id, label, 'Minéral', color, note, { roughness: 0.16, relief: 0.01, ...extra });
const scan = (id: LibraryMaterialPresetId, label: string, family: MaterialFamily, color: string, note: string, textureScale: number): MaterialPreset =>
  preset(id, label, family, color, note, { source: 'scan', textureScale, roughness: 0.2 });
const metal = (id: LibraryMaterialPresetId, label: string, color: string, note: string, extra: Extra = {}): MaterialPreset =>
  preset(id, label, 'Métal', color, note, { metalness: 1, roughness: 0.3, textureScale: 0.4, relief: 0.004, ...extra });
const fabric = (id: LibraryMaterialPresetId, label: string, color: string, note: string, extra: Extra = {}): MaterialPreset =>
  preset(id, label, 'Textile', color, note, { tintable: true, roughness: 0.9, textureScale: 0.2, relief: 0.5, sheen: 0.35, sheenRoughness: 0.55, ...extra });
const coat = (id: LibraryMaterialPresetId, label: string, color: string, note: string, extra: Extra = {}): MaterialPreset =>
  preset(id, label, 'Laque', color, note, { tintable: true, textureScale: 0.5, relief: 0.012, ...extra });
const glass = (id: LibraryMaterialPresetId, label: string, color: string, note: string, opacity: number, roughness: number, extra: Extra = {}): MaterialPreset =>
  preset(id, label, 'Verre', color, note, { source: 'plain', opacity, roughness, clearcoat: 1, clearcoatRoughness: 0.03, ...extra });

const LIBRARY_PRESETS: Record<LibraryMaterialPresetId, MaterialPreset> = {
  hetre: wood('hetre', 'Hêtre', '#d9b892', 'Le bois d’atelier le plus courant, clair et rosé'),
  chene: wood('chene', 'Chêne clair', '#c9a877', 'Bois noble, veinage marqué, pores ouverts'),
  frene: wood('frene', 'Frêne', '#dcc9a6', 'Très clair, grands dessins de veines'),
  noyer: wood('noyer', 'Noyer', '#6f4d36', 'Brun chocolat, haut de gamme'),
  sapelli: wood('sapelli', 'Acajou sapelli', '#84563f', 'Brun rouge, reflets rubanés'),
  iroko: wood('iroko', 'Iroko', '#b08845', 'Brun doré, résiste à l’humidité'),
  pin: wood('pin', 'Pin (bois rouge)', '#dcb679', 'Résineux du Nord, économique, veines rousses'),
  sapin: wood('sapin', 'Sapin (bois blanc)', '#e3d2ae', 'Résineux clair, structures et meubles peints'),
  teck: wood('teck', 'Teck', '#a67a44', 'Brun miel, extérieur et salles d’eau'),
  wenge: wood('wenge', 'Wengé', '#3d2c22', 'Presque noir, fil serré'),
  'chene-fume': wood('chene-fume', 'Chêne fumé', '#6e543c', 'Chêne assombri'),
  'chene-ceruse': wood('chene-ceruse', 'Chêne cérusé', '#c2b396', 'Pores remplis de blanc'),
  'placage-olivier': scan('placage-olivier', 'Placage d’olivier clair', 'Bois', '#e3cfa8', 'Placage clair à fil droit', 1),

  'laque-mate': coat('laque-mate', 'Laque mate', '#e6e2d8', 'MDF laqué, toutes teintes', { roughness: 0.62 }),
  'laque-satinee': coat('laque-satinee', 'Laque satinée', '#7f8d77', 'MDF laqué, toutes teintes', { roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
  'laque-brillante': coat('laque-brillante', 'Laque brillante', '#18232f', 'Effet miroir, cuisines et dressings', { roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03, relief: 0.004 }),
  melamine: coat('melamine', 'Mélaminé', '#ecebe5', 'Le panneau économique, grain perlé', { roughness: 0.55, relief: 0.03, textureScale: 0.2 }),
  'stratifie-mat': coat('stratifie-mat', 'Stratifié ultra-mat', '#1a1a1b', 'Anti-traces, plans de travail', { roughness: 0.92, relief: 0.004 }),

  'marbre-blanc-veine': scan('marbre-blanc-veine', 'Marbre blanc veiné', 'Minéral', '#d9d9da', 'Blanc à veines grises', 1.2),
  'marbre-beige-veine': scan('marbre-beige-veine', 'Marbre beige veiné', 'Minéral', '#e3dccb', 'Beige chaud à veines dorées', 1.2),
  'marbre-gris': scan('marbre-gris', 'Marbre gris', 'Minéral', '#b9b0a4', 'Gris doux, presque uni', 1.2),
  'marbre-noir-veine': scan('marbre-noir-veine', 'Marbre noir veiné', 'Minéral', '#2a2c2c', 'Noir à veines blanches', 1.2),
  'marbre-brun-veine': scan('marbre-brun-veine', 'Marbre brun veiné', 'Minéral', '#6b5a4b', 'Brun à veines claires', 1.2),
  travertin: stone('travertin', 'Travertin', '#d0bb98', 'Beige à lits et petites cavités', { roughness: 0.42, relief: 0.25 }),
  'granit-noir': stone('granit-noir', 'Granit noir', '#1b1c1e', 'Plans de travail, très résistant', { textureScale: 0.5 }),
  'granit-gris': stone('granit-gris', 'Granit gris', '#8d8f92', 'Moucheté gris, noir et blanc', { textureScale: 0.5 }),
  terrazzo: stone('terrazzo', 'Terrazzo', '#ddd7cc', 'Éclats de pierre dans un liant clair', { roughness: 0.22, textureScale: 0.5 }),
  'beton-cire': stone('beton-cire', 'Béton ciré', '#a8a6a0', 'Aspect minéral taloché', { roughness: 0.5, relief: 0.05 }),
  'quartz-blanc': stone('quartz-blanc', 'Quartz blanc', '#e2e1dd', 'Pierre reconstituée, unie'),

  'acier-brosse': metal('acier-brosse', 'Acier brossé', '#b9bcc0', 'Inox satiné, piètements et poignées', { roughness: 0.34, anisotropy: 0.5 }),
  'inox-poli': metal('inox-poli', 'Inox poli miroir', '#dfe2e4', 'Chromé, reflets nets', { roughness: 0.06, relief: 0 }),
  'laiton-brosse': metal('laiton-brosse', 'Laiton brossé', '#d8b46a', 'Doré chaud satiné', { anisotropy: 0.5 }),
  'laiton-poli': metal('laiton-poli', 'Laiton poli', '#e3c078', 'Doré brillant', { roughness: 0.1, relief: 0 }),
  'cuivre-brosse': metal('cuivre-brosse', 'Cuivre brossé', '#cf8f6c', 'Rose orangé', { anisotropy: 0.5 }),
  'bronze-vieilli': metal('bronze-vieilli', 'Bronze vieilli', '#6a513a', 'Brun patiné', { roughness: 0.34, textureScale: 0.6 }),
  'aluminium-anodise': metal('aluminium-anodise', 'Aluminium anodisé', '#c5c8cc', 'Gris clair satiné', { roughness: 0.42, relief: 0.002 }),
  'acier-thermolaque': metal('acier-thermolaque', 'Acier thermolaqué', '#1f2022', 'Peinture poudre, toutes teintes', { tintable: true, metalness: 0.3, roughness: 0.6, relief: 0.012 }),
  'fer-forge': metal('fer-forge', 'Fer forgé martelé', '#343436', 'Noir martelé, savoir-faire traditionnel', { metalness: 0.85, roughness: 0.42, relief: 1.4, textureScale: 0.25 }),
  'dore-champagne': metal('dore-champagne', 'Doré champagne', '#d9bfa0', 'Finition de quincaillerie', { roughness: 0.28, anisotropy: 0.5 }),

  lin: fabric('lin', 'Lin lavé', '#b7ad98', 'Toile naturelle, fil irrégulier', { relief: 0.3 }),
  'coton-panama': fabric('coton-panama', 'Coton panama', '#d8d0bf', 'Toile épaisse, natté', { relief: 0.55 }),
  'tissu-chine': fabric('tissu-chine', 'Tissu chiné', '#7f858c', 'Sergé deux tons, ne marque pas', { relief: 0.4 }),
  chevron: fabric('chevron', 'Chevron', '#a39680', 'Motif tissé à chevrons', { relief: 0.4 }),
  velours: fabric('velours', 'Velours', '#1b4f41', 'Très demandé en salon, reflets profonds', { relief: 0.12, sheen: 0.6, sheenRoughness: 0.5 }),
  'velours-cotele': fabric('velours-cotele', 'Velours côtelé', '#9a5a35', 'Côtes de 5 mm', { relief: 0.8, sheen: 0.5, sheenRoughness: 0.5 }),
  chenille: fabric('chenille', 'Chenille', '#7c7f6c', 'Fil pelucheux, doux et résistant', { relief: 0.9, sheen: 0.6, sheenRoughness: 0.5 }),
  bouclette: fabric('bouclette', 'Bouclette', '#d9d1c2', 'Petites boucles', { relief: 0.9, sheen: 0.4, sheenRoughness: 0.6 }),
  suedine: fabric('suedine', 'Suédine', '#9a7654', 'Microfibre aspect daim', { relief: 0.05, sheen: 0.45, sheenRoughness: 0.5 }),
  cuir: fabric('cuir', 'Cuir pleine fleur', '#7a4526', 'Se patine avec le temps', { roughness: 0.5, relief: 0.22, sheen: 0, textureScale: 0.25 }),
  'simili-cuir': fabric('simili-cuir', 'Simili cuir', '#1a1a1c', 'Facile à nettoyer, grain régulier', { roughness: 0.42, relief: 0.25, sheen: 0, textureScale: 0.25 }),

  'verre-clair': glass('verre-clair', 'Verre clair', '#dff0ea', 'Trempé, plateaux et tablettes', 0.22, 0.04),
  'verre-fume': glass('verre-fume', 'Verre fumé', '#3d4245', 'Gris', 0.6, 0.04),
  'verre-bronze': glass('verre-bronze', 'Verre bronze', '#7c5c3c', 'Brun doré', 0.55, 0.04),
  'verre-depoli': glass('verre-depoli', 'Verre dépoli', '#eef3f1', 'Translucide satiné', 0.78, 0.6, { clearcoat: 0 }),
  miroir: glass('miroir', 'Miroir', '#e9edef', 'Argenté', 1, 0.02, { metalness: 1, clearcoat: 0 }),
};

/** Toutes les matières que le moteur sait rendre : les dix d'origine, puis la bibliothèque. */
export const MATERIAL_PRESETS: Record<MaterialPresetId, MaterialPreset> = { ...LEGACY_PRESETS, ...LIBRARY_PRESETS };

export const MATERIAL_PRESET_LIST: readonly MaterialPreset[] = Object.values(MATERIAL_PRESETS);

/** La bibliothèque proposée aux artisans : sans les dix matières d'origine, qu'elle remplace. */
export const MATERIAL_LIBRARY: readonly MaterialPreset[] = Object.values(LIBRARY_PRESETS);

export const MATERIAL_FAMILIES: readonly MaterialFamily[] = ['Bois', 'Laque', 'Minéral', 'Métal', 'Textile', 'Verre'];

export const MATERIAL_FAMILY_LABELS: Record<MaterialFamily, string> = {
  Bois: 'Bois',
  Laque: 'Laques et panneaux',
  Minéral: 'Pierres',
  Métal: 'Métaux',
  Textile: 'Tissus et cuirs',
  Verre: 'Verres',
};

export const isMaterialPresetId = (key: string): key is MaterialPresetId => Object.hasOwn(MATERIAL_PRESETS, key);
export const isLegacyPreset = (id: MaterialPresetId): boolean => MATERIAL_PRESETS[id].source === undefined;

export interface MaterialFinish {
  id: MaterialFinishId;
  label: string;
  /** Multiplie la rugosité de la matière. */
  roughnessScale: number;
  clearcoat: number;
  clearcoatRoughness: number;
}

export const MATERIAL_FINISHES: Record<MaterialFinishId, MaterialFinish> = {
  brut: { id: 'brut', label: 'Brut poncé', roughnessScale: 1.35, clearcoat: 0, clearcoatRoughness: 0 },
  huile: { id: 'huile', label: 'Huilé mat', roughnessScale: 1.05, clearcoat: 0, clearcoatRoughness: 0 },
  'verni-satine': { id: 'verni-satine', label: 'Verni satiné', roughnessScale: 0.8, clearcoat: 0.55, clearcoatRoughness: 0.3 },
  'verni-brillant': { id: 'verni-brillant', label: 'Verni brillant', roughnessScale: 0.7, clearcoat: 1, clearcoatRoughness: 0.04 },
};

export const isMaterialFinishId = (key: string): key is MaterialFinishId => Object.hasOwn(MATERIAL_FINISHES, key);

/** Finitions proposées pour une matière : les bois de la bibliothèque seulement. */
export function finishesFor(id: MaterialPresetId): readonly MaterialFinish[] {
  const p = MATERIAL_PRESETS[id];
  return p.family === 'Bois' && p.source === 'generated' ? Object.values(MATERIAL_FINISHES) : [];
}

/** Teintes à poser sur un bois de la bibliothèque (multipliées avec son veinage). */
export const WOOD_STAINS: readonly { label: string; color: string }[] = [
  { label: 'Miel', color: '#e8b56e' },
  { label: 'Noyer', color: '#a8744c' },
  { label: 'Wengé', color: '#6b4a38' },
];

export interface ResolvedMaterial extends MaterialPreset {
  preset: MaterialPresetId;
  finish: MaterialFinish | null;
  /** Teinte explicite du document, quand il y en a une. */
  tint: string | null;
}

/** Fusionne un `MaterialSpec` avec les valeurs par défaut de son preset. */
export function resolveMaterial(spec: MaterialSpec): ResolvedMaterial {
  const preset = MATERIAL_PRESETS[spec.preset];
  const finish = spec.finish && finishesFor(spec.preset).length > 0 ? MATERIAL_FINISHES[spec.finish] : null;
  return {
    ...preset,
    preset: spec.preset,
    color: spec.color ?? preset.color,
    roughness: spec.roughness ?? preset.roughness,
    metalness: spec.metalness ?? preset.metalness,
    finish,
    tint: spec.color ?? null,
  };
}

/** Clé stable pour mettre en cache une matière résolue. */
export function materialKey(spec: MaterialSpec): string {
  const r = resolveMaterial(spec);
  return `${r.preset}|${r.color}|${r.roughness}|${r.metalness}|${r.finish?.id ?? ''}`;
}
