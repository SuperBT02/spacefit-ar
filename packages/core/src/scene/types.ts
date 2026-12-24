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

export type SceneNode = PrimitiveNode | GroupNode | BooleanNode | ShellNode;
export type NodeKind = SceneNode['kind'];

/* ── Matières ────────────────────────────────────────────────────────────────────────── */

export type MaterialPresetId =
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

/** Une matière = un preset PBR procédural + des surcharges optionnelles. */
export interface MaterialSpec {
  preset: MaterialPresetId;
  /** Couleur CSS hexadécimale (`#rrggbb`) ; défaut = couleur du preset. */
  color?: string;
  roughness?: number;
  metalness?: number;
}

/* ── Document ────────────────────────────────────────────────────────────────────────── */

export interface SceneDocumentMeta {
  source: 'catalog' | 'studio';
  productId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SceneDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  rootIds: NodeId[];
  nodes: Record<NodeId, SceneNode>;
  materials: Record<MaterialId, MaterialSpec>;
  meta: SceneDocumentMeta;
}
