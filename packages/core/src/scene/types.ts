import type { Meters, Radians } from '@spacefit/core/units';

/**
 * SceneDocument — modèle de données unique pour tout objet de l'application
 * (meuble du catalogue OU création du Studio). JSON pur, sérialisable, sans géométrie :
 * la géométrie est toujours dérivée de l'arbre (voir docs/ARCHITECTURE.md §3).
 */

export type NodeId = string & { readonly __brand: 'NodeId' };
export type MaterialId = string & { readonly __brand: 'MaterialId' };

export type Vec3 = readonly [x: number, y: number, z: number];

export interface Transform {
  /** Position du centre du nœud, relative au parent (mètres). */
  position: Vec3;
  /** Rotation d'Euler XYZ (radians). */
  rotation: readonly [x: Radians, y: Radians, z: Radians];
  scale: Vec3;
}

export const IDENTITY_TRANSFORM: Transform = {
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
};

/* ── Primitives paramétriques (toutes centrées sur leur origine) ─────────────────────── */

export interface BoxShape {
  type: 'box';
  width: Meters;
  depth: Meters;
  height: Meters;
  /** Rayon d'arrondi des arêtes (coussins, chants adoucis). */
  bevel?: Meters;
}

/** Planche : comme un bloc, mais pilotée par son épaisseur (axe Y). */
export interface PanelShape {
  type: 'panel';
  width: Meters;
  depth: Meters;
  thickness: Meters;
}

/** Cylindre d'axe Y ; `radiusTop` permet un pied fuselé. */
export interface CylinderShape {
  type: 'cylinder';
  radius: Meters;
  radiusTop?: Meters;
  height: Meters;
}

export interface SphereShape {
  type: 'sphere';
  radius: Meters;
}

/** Tube / profilé creux d'axe Y. `outer` = diamètre (rond) ou côté (carré) extérieur. */
export interface TubeShape {
  type: 'tube';
  profile: 'round' | 'square';
  outer: Meters;
  wall: Meters;
  length: Meters;
}

export type PrimitiveShape = BoxShape | PanelShape | CylinderShape | SphereShape | TubeShape;
export type PrimitiveType = PrimitiveShape['type'];

/* ── Nœuds ───────────────────────────────────────────────────────────────────────────── */

interface BaseNode {
  id: NodeId;
  name: string;
  parentId: NodeId | null;
  transform: Transform;
  visible: boolean;
  locked: boolean;
}

/** Feuille : une pièce paramétrique avec sa matière. */
export interface PrimitiveNode extends BaseNode {
  kind: 'primitive';
  shape: PrimitiveShape;
  materialId: MaterialId;
}

/** Assemblage parent-enfant (« Attacher » sans fusion). */
export interface GroupNode extends BaseNode {
  kind: 'group';
  childIds: NodeId[];
}

export type BooleanOp = 'union' | 'subtract' | 'intersect';

/** Opération booléenne non destructive (« Couper », « Attacher » avec fusion). */
export interface BooleanNode extends BaseNode {
  kind: 'boolean';
  op: BooleanOp;
  /** Opérande A — porte la matière du résultat. */
  baseId: NodeId;
  /** Opérandes B… — masqués dans le rendu final. */
  toolIds: NodeId[];
}

export type BoxFace = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

/** « Vider » : évidement d'un volume avec épaisseur de paroi paramétrable. */
export interface ShellNode extends BaseNode {
  kind: 'shell';
  sourceId: NodeId;
  wall: Meters;
  openFaces: BoxFace[];
}

/**
 * Fichier CAO importé (document v2, EF-23). Le nœud ne porte JAMAIS le contenu du fichier :
 * seulement sa référence dans l'atelier et l'empreinte du modèle converti. Son origine est le
 * centre de sa boîte englobante, comme pour une primitive ; `size` vient de la conversion et ne
 * se modifie pas (les cotes d'un fichier importé se changent dans le logiciel d'origine).
 */
export interface AssetNode extends BaseNode {
  kind: 'asset';
  /** Identifiant du fichier importé dans l'organisation. */
  assetId: string;
  /** Empreinte SHA-256 du modèle web converti : ce qui a été vu et, plus tard, approuvé. */
  sha256: string;
  /** Cotes hors-tout mesurées sur le modèle converti. */
  size: { width: Meters; depth: Meters; height: Meters };
  /**
   * Matière CHOISIE par l'artisan pour une pièce (identifiant de pièce du modèle → matière).
   * Une pièce absente de cette table est rendue en gris neutre : elle n'a pas de matière.
   */
  partMaterials: Record<string, MaterialId>;
}

export type SceneNode = PrimitiveNode | GroupNode | BooleanNode | ShellNode | AssetNode;
export type NodeKind = SceneNode['kind'];

/* ── Matières ────────────────────────────────────────────────────────────────────────── */

/** Les dix matières d'origine : leur identifiant et leur rendu ne changent pas. */
export type LegacyMaterialPresetId =
  | 'oak'
  | 'walnut'
  | 'concrete'
  | 'marble'
  | 'brushedSteel'
  | 'blackMetal'
  | 'boucle'
  | 'tintedGlass'
  | 'lacquer'
  | 'linen';

/** Bibliothèque de matières (décembre 2026). Les clés sont stables : elles voyagent dans l'API. */
export type LibraryMaterialPresetId =
  // Bois
  | 'hetre'
  | 'chene'
  | 'frene'
  | 'noyer'
  | 'sapelli'
  | 'iroko'
  | 'pin'
  | 'sapin'
  | 'teck'
  | 'wenge'
  | 'chene-fume'
  | 'chene-ceruse'
  | 'placage-olivier'
  // Laques et panneaux
  | 'laque-mate'
  | 'laque-satinee'
  | 'laque-brillante'
  | 'melamine'
  | 'stratifie-mat'
  // Pierres et minéraux
  | 'marbre-blanc-veine'
  | 'marbre-beige-veine'
  | 'marbre-gris'
  | 'marbre-noir-veine'
  | 'marbre-brun-veine'
  | 'travertin'
  | 'granit-noir'
  | 'granit-gris'
  | 'terrazzo'
  | 'beton-cire'
  | 'quartz-blanc'
  // Métaux
  | 'acier-brosse'
  | 'inox-poli'
  | 'laiton-brosse'
  | 'laiton-poli'
  | 'cuivre-brosse'
  | 'bronze-vieilli'
  | 'aluminium-anodise'
  | 'acier-thermolaque'
  | 'fer-forge'
  | 'dore-champagne'
  // Tissus et cuirs
  | 'lin'
  | 'coton-panama'
  | 'tissu-chine'
  | 'chevron'
  | 'velours'
  | 'velours-cotele'
  | 'chenille'
  | 'bouclette'
  | 'suedine'
  | 'cuir'
  | 'simili-cuir'
  // Verres
  | 'verre-clair'
  | 'verre-fume'
  | 'verre-bronze'
  | 'verre-depoli'
  | 'miroir';

export type MaterialPresetId = LegacyMaterialPresetId | LibraryMaterialPresetId;

/** Finition d'un bois : elle change la brillance, pas le dessin du bois. */
export type MaterialFinishId = 'brut' | 'huile' | 'verni-satine' | 'verni-brillant';

/** Une matière = un preset PBR + des surcharges optionnelles. */
export interface MaterialSpec {
  preset: MaterialPresetId;
  /**
   * Couleur CSS hexadécimale (`#rrggbb`). Matière teintable (tissu, laque) : sa teinte.
   * Bois : une teinte posée par-dessus le veinage. Défaut = celle du preset.
   */
  color?: string;
  roughness?: number;
  metalness?: number;
  /** Finition (bois seulement) ; défaut = aspect naturel du preset. */
  finish?: MaterialFinishId;
}

/* ── Document ────────────────────────────────────────────────────────────────────────── */

export interface SceneDocumentMeta {
  source: 'catalog' | 'studio';
  productId?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Version du schéma. La v2 ajoute le nœud `asset` ; tout document v1 est un document v2 valide
 * une fois son numéro changé (`migrateDocument`), et la v1 reste lisible.
 */
export type SchemaVersion = 1 | 2;
export const CURRENT_SCHEMA_VERSION = 2;

export interface SceneDocument {
  schemaVersion: SchemaVersion;
  id: string;
  name: string;
  rootIds: NodeId[];
  nodes: Record<NodeId, SceneNode>;
  materials: Record<MaterialId, MaterialSpec>;
  meta: SceneDocumentMeta;
}
