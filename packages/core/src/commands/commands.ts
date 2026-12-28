import { Matrix4, Vector3 } from 'three';
import { assertNever } from '@spacefit/core/assertNever';
import {
  computeBounds,
  getParentWorldMatrix,
  matrixToTransform,
  shapeSize,
  transformToMatrix,
} from '@spacefit/core/geometry';
import {
  getChildIds,
  getNode,
  IDENTITY_TRANSFORM,
  type BooleanNode,
  type BooleanOp,
  type BoxFace,
  type GroupNode,
  type MaterialId,
  type MaterialSpec,
  type NodeId,
  type PrimitiveNode,
  type PrimitiveShape,
  type SceneDocument,
  type SceneNode,
  type ShellNode,
  type Transform,
  type Vec3,
} from '@spacefit/core/scene';
import { round, type Dimensions, type Meters } from '@spacefit/core/units';

/**
 * Commandes du Studio : chaque fonction renvoie une « recette » qui modifie un brouillon
 * du document. Les recettes sont exécutées par `core/history` via immer, qui en déduit
 * automatiquement les patches d'annulation — aucun `undo()` n'est écrit à la main.
 * Les identifiants des nœuds créés sont fournis par l'appelant (commandes déterministes).
 */
export type Recipe = (draft: SceneDocument) => void;

type Axis = 'x' | 'y' | 'z';
const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
/** Dimension minimale d'une pièce : 1 mm. */
const MIN_SIZE: Meters = 0.001;

/* ── Aides internes ───────────────────────────────────────────────────────────────────── */

function baseNode(id: NodeId, name: string, parentId: NodeId | null) {
  return { id, name, parentId, visible: true, locked: false };
}

/** Liste ordonnée contenant `id` chez son parent (racines ou enfants d'un groupe). */
function siblingList(draft: SceneDocument, id: NodeId): NodeId[] | null {
  const { parentId } = getNode(draft, id);
  if (parentId === null) return draft.rootIds;
  const parent = getNode(draft, parentId);
  return parent.kind === 'group' ? parent.childIds : null;
}

function removeSubtree(draft: SceneDocument, id: NodeId): void {
  for (const childId of getChildIds(getNode(draft, id))) removeSubtree(draft, childId);
  delete draft.nodes[id];
}

/** Remplace `oldId` par `newIds` à l'emplacement qu'il occupe chez son parent. */
function replaceInParent(draft: SceneDocument, oldId: NodeId, parentId: NodeId | null, newIds: NodeId[]): void {
  if (parentId === null) {
    draft.rootIds.splice(draft.rootIds.indexOf(oldId), 1, ...newIds);
    return;
  }
  const parent = getNode(draft, parentId);
  switch (parent.kind) {
    case 'group':
      parent.childIds.splice(parent.childIds.indexOf(oldId), 1, ...newIds);
      return;
    case 'boolean': {
      const [first, ...rest] = newIds;
      if (parent.baseId === oldId && first) {
        parent.baseId = first;
        parent.toolIds.unshift(...rest);
      } else {
        parent.toolIds.splice(parent.toolIds.indexOf(oldId), 1, ...newIds);
      }
      return;
    }
    case 'shell': {
      const [first] = newIds;
      if (first) parent.sourceId = first;
      return;
    }
    case 'primitive':
    case 'asset':
      return;
    default:
      assertNever(parent);
  }
}

/** Toutes les primitives d'un sous-arbre. */
function primitivesOf(draft: SceneDocument, id: NodeId): PrimitiveNode[] {
  const node = getNode(draft, id);
  if (node.kind === 'primitive') return [node];
  return getChildIds(node).flatMap((childId) => primitivesOf(draft, childId));
}

function pruneMaterials(draft: SceneDocument): void {
  const used = new Set<string>();
  for (const node of Object.values(draft.nodes)) {
    if (node.kind === 'primitive') used.add(node.materialId);
    if (node.kind === 'asset') for (const materialId of Object.values(node.partMaterials)) used.add(materialId);
  }
  for (const materialId of Object.keys(draft.materials)) {
    if (!used.has(materialId)) delete draft.materials[materialId as MaterialId];
  }
}

/** Déplace un nœud d'un vecteur exprimé dans le repère MONDE. */
function translateWorld(draft: SceneDocument, id: NodeId, delta: Vec3): void {
  if (delta.every((value) => Math.abs(value) < 1e-9)) return;
  const node = getNode(draft, id);
  // Seule la partie linéaire (rotation + échelle) du parent s'applique à un vecteur.
  const inverseParent = getParentWorldMatrix(draft, id).invert().setPosition(0, 0, 0);
  const local = new Vector3(...delta).applyMatrix4(inverseParent);
  const [x, y, z] = node.transform.position;
  node.transform = {
    ...node.transform,
    position: [round(x + local.x, 6), round(y + local.y, 6), round(z + local.z, 6)],
  };
}

/**
 * L'enveloppe (opération ou évidement) reprend la transformation de sa pièce principale,
 * qui devient l'identité ; les autres opérandes sont ré-exprimés dans ce repère. Rien ne
 * bouge à l'écran, mais l'opération se manipule alors comme la pièce d'origine : poignées
 * à son centre, position et rotation lisibles dans l'inspecteur.
 */
function adoptTransform(draft: SceneDocument, wrapperId: NodeId, mainId: NodeId, otherIds: readonly NodeId[]): void {
  const main = getNode(draft, mainId);
  const inverse = transformToMatrix(main.transform).invert();
  for (const id of otherIds) {
    const other = getNode(draft, id);
    other.transform = matrixToTransform(new Matrix4().multiplyMatrices(inverse, transformToMatrix(other.transform)));
  }
  getNode(draft, wrapperId).transform = main.transform;
  main.transform = IDENTITY_TRANSFORM;
}

/** Place le pivot d'un groupe au centre de son contenu, sans déplacer celui-ci. */
function centerGroupPivot(draft: SceneDocument, groupId: NodeId): void {
  const group = getNode(draft, groupId);
  if (group.kind !== 'group' || group.childIds.length === 0) return;
  const matrix = getParentWorldMatrix(draft, groupId).multiply(transformToMatrix(group.transform));
  const offset = new Vector3(...computeBounds(draft, [groupId]).center).applyMatrix4(matrix.clone().invert());
  if (offset.lengthSq() < 1e-12) return;
  const shift = new Matrix4().makeTranslation(-offset.x, -offset.y, -offset.z);
  for (const childId of group.childIds) {
    const child = getNode(draft, childId);
    child.transform = matrixToTransform(new Matrix4().multiplyMatrices(shift, transformToMatrix(child.transform)));
  }
  group.transform = matrixToTransform(
    transformToMatrix(group.transform).multiply(new Matrix4().makeTranslation(offset.x, offset.y, offset.z)),
  );
}

/** Recentre le pivot de tous les groupes (document importé du catalogue). */
export function centerGroupPivots(): Recipe {
  return (draft) => {
    // Les groupes parents d'abord : recentrer un parent ne déplace pas ses enfants à l'écran.
    const visit = (ids: readonly NodeId[]) => {
      for (const id of ids) {
        centerGroupPivot(draft, id);
        visit(getChildIds(getNode(draft, id)));
      }
    };
    visit(draft.rootIds);
  };
}

function touch(draft: SceneDocument): void {
  draft.meta.updatedAt = Date.now();
}

/** Vrai si tous les nœuds partagent le même parent, lequel accepte une liste d'enfants. */
export function areSiblings(doc: SceneDocument, ids: readonly NodeId[]): boolean {
  const [first] = ids;
  if (!first) return false;
  const parentId = getNode(doc, first).parentId;
  if (parentId !== null && getNode(doc, parentId).kind !== 'group') return false;
  return ids.every((id) => getNode(doc, id).parentId === parentId);
}

/* ── Création ─────────────────────────────────────────────────────────────────────────── */

export interface AddPrimitiveArgs {
  id: NodeId;
  name: string;
  shape: PrimitiveShape;
  material: MaterialSpec;
  /** Position du centre (m). Par défaut : posée au sol, à l'origine. */
  position?: Vec3;
}

export function addPrimitive({ id, name, shape, material, position }: AddPrimitiveArgs): Recipe {
  return (draft) => {
    const materialId = `m_${id}` as MaterialId;
    draft.materials[materialId] = material;
    draft.nodes[id] = {
      ...baseNode(id, name, null),
      kind: 'primitive',
      shape,
      materialId,
      transform: {
        ...IDENTITY_TRANSFORM,
        position: position ?? [0, round(shapeSize(shape).height / 2, 6), 0],
      },
    };
    draft.rootIds.push(id);
    touch(draft);
  };
}

export interface AddAssetArgs {
  id: NodeId;
  name: string;
  /** Fichier importé de l'atelier et empreinte de son modèle converti. */
  assetId: string;
  sha256: string;
  /** Cotes mesurées par la conversion (m). */
  size: Dimensions;
  /** Position du centre (m). Par défaut : posé au sol, à l'origine. */
  position?: Vec3;
}

/** Ajoute un fichier importé. Le document passe en v2, seule version qui connaît ce nœud. */
export function addAsset({ id, name, assetId, sha256, size, position }: AddAssetArgs): Recipe {
  return (draft) => {
    draft.schemaVersion = 2;
    draft.nodes[id] = {
      ...baseNode(id, name, null),
      kind: 'asset',
      assetId,
      sha256,
      size: { width: size.width, depth: size.depth, height: size.height },
      partMaterials: {},
      transform: { ...IDENTITY_TRANSFORM, position: position ?? [0, round(size.height / 2, 6), 0] },
    };
    draft.rootIds.push(id);
    touch(draft);
  };
}

/**
 * Matière CHOISIE pour des pièces d'un fichier importé (EF-23). `null` retire le choix : la pièce
 * revient au gris neutre. Les cotes, elles, ne se modifient jamais ici.
 */
export function setAssetPartMaterial(id: NodeId, partIds: readonly string[], material: MaterialSpec | null): Recipe {
  return (draft) => {
    const node = getNode(draft, id);
    if (node.kind !== 'asset') return;
    for (const partId of partIds) {
      if (material === null) {
        delete node.partMaterials[partId];
        continue;
      }
      const materialId = `m_${id}_${partId}` as MaterialId;
      node.partMaterials[partId] = materialId;
      draft.materials[materialId] = { ...material };
    }
    pruneMaterials(draft);
    touch(draft);
  };
}

/** Vrai si le sous-arbre contient un fichier importé : il ne se coupe, ne s'évide ni ne se fusionne. */
function holdsAsset(draft: SceneDocument, id: NodeId): boolean {
  const node = getNode(draft, id);
  return node.kind === 'asset' || getChildIds(node).some((childId) => holdsAsset(draft, childId));
}

/* ── Propriétés ───────────────────────────────────────────────────────────────────────── */

export function renameNode(id: NodeId, name: string): Recipe {
  return (draft) => {
    getNode(draft, id).name = name.trim() || 'Sans nom';
    touch(draft);
  };
}

export function renameDocument(name: string): Recipe {
  return (draft) => {
    draft.name = name.trim() || 'Création sans titre';
    touch(draft);
  };
}

export function setVisible(id: NodeId, visible: boolean): Recipe {
  return (draft) => {
    getNode(draft, id).visible = visible;
    touch(draft);
  };
}

export function setLocked(id: NodeId, locked: boolean): Recipe {
  return (draft) => {
    getNode(draft, id).locked = locked;
    touch(draft);
  };
}

export function setTransform(id: NodeId, transform: Partial<Transform>): Recipe {
  return (draft) => {
    const node = getNode(draft, id);
    node.transform = { ...node.transform, ...transform };
    touch(draft);
  };
}

/** Remplace la forme d'une primitive (saisie numérique des dimensions). */
export function setShape(id: NodeId, shape: PrimitiveShape): Recipe {
  return (draft) => {
    const node = getNode(draft, id);
    if (node.kind !== 'primitive') return;
    node.shape = clampShape(shape);
    touch(draft);
  };
}

function clampShape(shape: PrimitiveShape): PrimitiveShape {
  const min = (value: number) => Math.max(MIN_SIZE, round(value, 6));
  switch (shape.type) {
    case 'box':
      return { ...shape, width: min(shape.width), depth: min(shape.depth), height: min(shape.height) };
    case 'panel':
      return { ...shape, width: min(shape.width), depth: min(shape.depth), thickness: min(shape.thickness) };
    case 'cylinder':
      return { ...shape, radius: min(shape.radius), height: min(shape.height) };
    case 'sphere':
      return { ...shape, radius: min(shape.radius) };
    case 'tube': {
      const outer = min(shape.outer);
      return { ...shape, outer, length: min(shape.length), wall: Math.min(min(shape.wall), outer / 2 - MIN_SIZE / 2) };
    }
    default:
      return assertNever(shape);
  }
}

/** Applique un facteur d'échelle par axe aux DIMENSIONS d'une forme (jamais à `scale`). */
export function scaleShape(shape: PrimitiveShape, [sx, sy, sz]: Vec3): PrimitiveShape {
  const radial = Math.max(Math.abs(sx), Math.abs(sz));
  switch (shape.type) {
    case 'box':
      return clampShape({ ...shape, width: shape.width * sx, height: shape.height * sy, depth: shape.depth * sz });
    case 'panel':
      return clampShape({ ...shape, width: shape.width * sx, thickness: shape.thickness * sy, depth: shape.depth * sz });
    case 'cylinder':
      return clampShape({
        ...shape,
        radius: shape.radius * radial,
        height: shape.height * sy,
        ...(shape.radiusTop !== undefined ? { radiusTop: shape.radiusTop * radial } : {}),
      });
    case 'sphere':
      return clampShape({ ...shape, radius: shape.radius * Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz)) });
    case 'tube':
      return clampShape({ ...shape, outer: shape.outer * radial, length: shape.length * sy });
    default:
      return assertNever(shape);
  }
}

/**
 * Valide un geste du gizmo. Une mise à l'échelle d'une primitive est convertie en vraies
 * dimensions (cm) : `transform.scale` reste à 1, ce qui garde les cotes et textures justes.
 */
export function applyGizmoTransform(id: NodeId, transform: Transform): Recipe {
  return (draft) => {
    const node = getNode(draft, id);
    const [sx, sy, sz] = transform.scale;
    // Un volume évidé se redimensionne via sa pièce source : la paroi garde son épaisseur.
    const resizable =
      node.kind === 'primitive' ? node : node.kind === 'shell' ? getNode(draft, node.sourceId) : null;
    if (resizable?.kind === 'primitive') {
      resizable.shape = scaleShape(resizable.shape, [Math.abs(sx), Math.abs(sy), Math.abs(sz)]);
      node.transform = { ...transform, scale: [1, 1, 1] };
    } else if (node.kind === 'asset') {
      // Un fichier importé reste à l'échelle 1:1 : il se déplace et se tourne, jamais ne s'étire.
      node.transform = { ...transform, scale: [1, 1, 1] };
    } else {
      node.transform = transform;
    }
    touch(draft);
  };
}

/** Affecte une matière à toutes les primitives des nœuds donnés (une matière par pièce). */
export function setMaterial(ids: readonly NodeId[], material: MaterialSpec): Recipe {
  return (draft) => {
    for (const id of ids) {
      for (const primitive of primitivesOf(draft, id)) {
        const materialId = `m_${primitive.id}` as MaterialId;
        primitive.materialId = materialId;
        draft.materials[materialId] = { ...material };
      }
    }
    pruneMaterials(draft);
    touch(draft);
  };
}

/* ── Suppression / duplication ────────────────────────────────────────────────────────── */

function deleteNode(draft: SceneDocument, id: NodeId): void {
  const node = draft.nodes[id];
  if (!node) return;
  const parent = node.parentId ? getNode(draft, node.parentId) : null;

  if (parent?.kind === 'shell' || (parent?.kind === 'boolean' && parent.baseId === id)) {
    // Supprimer la pièce de base d'une opération supprime l'opération entière.
    deleteNode(draft, parent.id);
    return;
  }
  if (parent?.kind === 'boolean') {
    parent.toolIds.splice(parent.toolIds.indexOf(id), 1);
    removeSubtree(draft, id);
    if (parent.toolIds.length === 0) unwrapNode(draft, parent.id);
    return;
  }

  const list = siblingList(draft, id);
  list?.splice(list.indexOf(id), 1);
  removeSubtree(draft, id);
  if (parent?.kind === 'group' && parent.childIds.length === 0) deleteNode(draft, parent.id);
}

export function deleteNodes(ids: readonly NodeId[]): Recipe {
  return (draft) => {
    for (const id of ids) deleteNode(draft, id);
    pruneMaterials(draft);
    touch(draft);
  };
}

export interface DuplicateArgs {
  ids: readonly NodeId[];
  /** Fournit un identifiant neuf pour chaque nœud copié. */
  newId: () => NodeId;
  /** Décalage de la copie dans le repère monde (m). */
  offset?: Vec3;
}

export function duplicateNodes({ ids, newId, offset = [0.1, 0, 0.1] }: DuplicateArgs): Recipe {
  return (draft) => {
    const clone = (id: NodeId, parentId: NodeId | null): NodeId => {
      const source = getNode(draft, id);
      const copyId = newId();
      const common = { ...baseNode(copyId, source.name, parentId), transform: source.transform, visible: source.visible };
      let copy: SceneNode;
      switch (source.kind) {
        case 'primitive': {
          const materialId = `m_${copyId}` as MaterialId;
          const material = draft.materials[source.materialId];
          if (material) draft.materials[materialId] = { ...material };
          copy = { ...common, kind: 'primitive', shape: { ...source.shape }, materialId };
          break;
        }
        case 'group':
          copy = { ...common, kind: 'group', childIds: source.childIds.map((childId) => clone(childId, copyId)) };
          break;
        case 'boolean':
          copy = {
            ...common,
            kind: 'boolean',
            op: source.op,
            baseId: clone(source.baseId, copyId),
            toolIds: source.toolIds.map((toolId) => clone(toolId, copyId)),
          };
          break;
        case 'shell':
          copy = {
            ...common,
            kind: 'shell',
            wall: source.wall,
            openFaces: [...source.openFaces],
            sourceId: clone(source.sourceId, copyId),
          };
          break;
        case 'asset':
          // Même fichier importé, mêmes matières de pièce : rien n'est copié côté stockage.
          copy = { ...common, kind: 'asset', assetId: source.assetId, sha256: source.sha256, size: { ...source.size }, partMaterials: { ...source.partMaterials } };
          break;
        default:
          return assertNever(source);
      }
      draft.nodes[copyId] = copy;
      return copyId;
    };

    for (const id of ids) {
      const list = siblingList(draft, id);
      if (!list) continue; // un opérande ne se duplique pas hors de son opération
      const source = getNode(draft, id);
      const copyId = clone(id, source.parentId);
      getNode(draft, copyId).name = `${source.name} (copie)`;
      list.splice(list.indexOf(id) + 1, 0, copyId);
      translateWorld(draft, copyId, offset);
    }
    touch(draft);
  };
}

/* ── Attacher : grouper / fusionner / défaire ─────────────────────────────────────────── */

/** Retire les nœuds de leur liste commune et renvoie l'index où insérer leur remplaçant. */
function extractSiblings(draft: SceneDocument, ids: readonly NodeId[]): { list: NodeId[]; index: number; parentId: NodeId | null } | null {
  const [first] = ids;
  if (!first || !areSiblings(draft, ids)) return null;
  const list = siblingList(draft, first);
  if (!list) return null;
  const index = Math.min(...ids.map((id) => list.indexOf(id)));
  for (const id of ids) list.splice(list.indexOf(id), 1);
  return { list, index, parentId: getNode(draft, first).parentId };
}

export function groupNodes(ids: readonly NodeId[], groupId: NodeId, name = 'Groupe'): Recipe {
  return (draft) => {
    const slot = extractSiblings(draft, ids);
    if (!slot) return;
    const group: GroupNode = {
      ...baseNode(groupId, name, slot.parentId),
      kind: 'group',
      transform: IDENTITY_TRANSFORM,
      childIds: [...ids],
    };
    draft.nodes[groupId] = group;
    for (const id of ids) getNode(draft, id).parentId = groupId;
    slot.list.splice(slot.index, 0, groupId);
    centerGroupPivot(draft, groupId);
    touch(draft);
  };
}

export interface BooleanArgs {
  id: NodeId;
  op: BooleanOp;
  /** Pièce conservée (A). */
  baseId: NodeId;
  /** Pièces appliquées (B…). */
  toolIds: readonly NodeId[];
  name?: string;
}

const BOOLEAN_NAMES: Record<BooleanOp, string> = {
  union: 'Fusion',
  subtract: 'Découpe',
  intersect: 'Intersection',
};

/** Opération booléenne non destructive : les opérandes deviennent enfants du nouveau nœud. */
export function booleanNodes({ id, op, baseId, toolIds, name }: BooleanArgs): Recipe {
  return (draft) => {
    if (toolIds.length === 0 || toolIds.includes(baseId)) return;
    if ([baseId, ...toolIds].some((operandId) => holdsAsset(draft, operandId))) return;
    const slot = extractSiblings(draft, [baseId, ...toolIds]);
    if (!slot) return;
    const node: BooleanNode = {
      ...baseNode(id, name ?? BOOLEAN_NAMES[op], slot.parentId),
      kind: 'boolean',
      transform: IDENTITY_TRANSFORM,
      op,
      baseId,
      toolIds: [...toolIds],
    };
    draft.nodes[id] = node;
    for (const operandId of [baseId, ...toolIds]) getNode(draft, operandId).parentId = id;
    slot.list.splice(slot.index, 0, id);
    adoptTransform(draft, id, baseId, toolIds);
    touch(draft);
  };
}

export function setBooleanOp(id: NodeId, op: BooleanOp): Recipe {
  return (draft) => {
    const node = getNode(draft, id);
    if (node.kind !== 'boolean') return;
    node.op = op;
    touch(draft);
  };
}

/** Défait un groupe ou une opération : ses enfants reprennent sa place, sans bouger. */
function unwrapNode(draft: SceneDocument, id: NodeId): void {
  const node = getNode(draft, id);
  if (node.kind === 'primitive') return;
  const childIds = [...getChildIds(node)];
  const parent = node.parentId ? getNode(draft, node.parentId) : null;

  // Un emplacement unique (base d'une opération, source d'un évidement) ne peut pas
  // recevoir plusieurs pièces : l'opération devient alors un simple groupe.
  const singleSlot = parent?.kind === 'shell' || (parent?.kind === 'boolean' && parent.baseId === id);
  if (singleSlot && childIds.length > 1) {
    draft.nodes[id] = {
      ...baseNode(id, node.name, node.parentId),
      kind: 'group',
      transform: node.transform,
      visible: node.visible,
      childIds,
    };
    return;
  }

  const matrix = transformToMatrix(node.transform);
  for (const childId of childIds) {
    const child = getNode(draft, childId);
    child.transform = matrixToTransform(new Matrix4().multiplyMatrices(matrix, transformToMatrix(child.transform)));
    child.parentId = node.parentId;
  }
  replaceInParent(draft, id, node.parentId, childIds);
  delete draft.nodes[id];
}

export function ungroupNode(id: NodeId): Recipe {
  return (draft) => {
    unwrapNode(draft, id);
    touch(draft);
  };
}

/* ── Vider ────────────────────────────────────────────────────────────────────────────── */

export interface HollowArgs {
  id: NodeId;
  sourceId: NodeId;
  wall: Meters;
  openFaces: readonly BoxFace[];
}

/** Évide un volume : la pièce d'origine devient la source d'un nœud « Vider ». */
export function hollowNode({ id, sourceId, wall, openFaces }: HollowArgs): Recipe {
  return (draft) => {
    const source = getNode(draft, sourceId);
    if (holdsAsset(draft, sourceId)) return;
    const parentId = source.parentId;
    const shell: ShellNode = {
      ...baseNode(id, `${source.name} évidé`, parentId),
      kind: 'shell',
      transform: IDENTITY_TRANSFORM,
      sourceId,
      wall: Math.max(MIN_SIZE, wall),
      openFaces: [...openFaces],
    };
    draft.nodes[id] = shell;
    replaceInParent(draft, sourceId, parentId, [id]);
    source.parentId = id;
    adoptTransform(draft, id, sourceId, []);
    touch(draft);
  };
}

export function setShell(id: NodeId, params: { wall?: Meters; openFaces?: readonly BoxFace[] }): Recipe {
  return (draft) => {
    const node = getNode(draft, id);
    if (node.kind !== 'shell') return;
    if (params.wall !== undefined) node.wall = Math.max(MIN_SIZE, params.wall);
    if (params.openFaces !== undefined) node.openFaces = [...params.openFaces];
    touch(draft);
  };
}

/* ── Couper ───────────────────────────────────────────────────────────────────────────── */

export interface CutArgs {
  /** Identifiant du nœud « Découpe » créé. */
  id: NodeId;
  /** Identifiant du volume de coupe créé. */
  cutterId: NodeId;
  targetId: NodeId;
  axis: Axis;
  /** Position du plan le long de l'axe, dans le repère monde (m). */
  position: Meters;
  /** Côté conservé : `min` = en deçà du plan, `max` = au-delà. */
  keep: 'min' | 'max';
}

/**
 * Coupe une pièce par un plan perpendiculaire à un axe. Le plan est matérialisé par un
 * bloc « demi-espace » soustrait : il reste déplaçable après coup pour ajuster la coupe.
 */
export function cutNode({ id, cutterId, targetId, axis, position, keep }: CutArgs): Recipe {
  return (draft) => {
    const target = getNode(draft, targetId);
    if (target.parentId !== null && getNode(draft, target.parentId).kind !== 'group') return;
    if (holdsAsset(draft, targetId)) return;
    const bounds = computeBounds(draft, [targetId]);
    const index = AXIS_INDEX[axis];
    const lo = bounds.min[index] ?? 0;
    const hi = bounds.max[index] ?? 0;
    if (position <= lo + MIN_SIZE || position >= hi - MIN_SIZE) return; // plan hors de la pièce

    const margin = 0.05;
    const size: [number, number, number] = [
      bounds.size.width + margin * 2,
      bounds.size.height + margin * 2,
      bounds.size.depth + margin * 2,
    ];
    const center: [number, number, number] = [...bounds.center];
    // Le bloc couvre tout le côté à retirer, plus une marge pour une coupe franche.
    const removedLo = keep === 'min' ? position : lo - margin;
    const removedHi = keep === 'min' ? hi + margin : position;
    size[index] = removedHi - removedLo;
    center[index] = (removedLo + removedHi) / 2;

    const firstPrimitive = primitivesOf(draft, targetId)[0];
    const materialId = `m_${cutterId}` as MaterialId;
    draft.materials[materialId] = { ...(firstPrimitive ? draft.materials[firstPrimitive.materialId] : undefined) ?? { preset: 'oak' } };

    const worldToParent = getParentWorldMatrix(draft, targetId).invert();
    draft.nodes[cutterId] = {
      ...baseNode(cutterId, 'Plan de coupe', null),
      kind: 'primitive',
      shape: { type: 'box', width: round(size[0], 6), height: round(size[1], 6), depth: round(size[2], 6) },
      materialId,
      transform: matrixToTransform(worldToParent.multiply(new Matrix4().makeTranslation(...center))),
    };
    // Le volume de coupe rejoint d'abord la fratrie de la cible, puis l'opération les enveloppe.
    getNode(draft, cutterId).parentId = target.parentId;
    siblingList(draft, targetId)?.push(cutterId);
    booleanNodes({ id, op: 'subtract', baseId: targetId, toolIds: [cutterId], name: `${target.name} coupé` })(draft);
  };
}

/* ── Aligner / poser ──────────────────────────────────────────────────────────────────── */

export type AlignMode =
  /** Aligne les faces minimales, les centres ou les faces maximales. */
  | 'min'
  | 'center'
  | 'max'
  /** Accole bord à bord : après la référence (`after`) ou avant (`before`). */
  | 'after'
  | 'before';

/** Aligne chaque nœud sur le PREMIER de la liste (la référence), le long d'un axe. */
export function alignNodes(ids: readonly NodeId[], axis: Axis, mode: AlignMode): Recipe {
  return (draft) => {
    const [referenceId, ...others] = ids;
    if (!referenceId) return;
    const index = AXIS_INDEX[axis];
    const reference = computeBounds(draft, [referenceId]);
    for (const id of others) {
      const bounds = computeBounds(draft, [id]);
      const at = (b: typeof bounds, key: 'min' | 'max' | 'center') => b[key][index] ?? 0;
      let shift: number;
      switch (mode) {
        case 'min':
          shift = at(reference, 'min') - at(bounds, 'min');
          break;
        case 'center':
          shift = at(reference, 'center') - at(bounds, 'center');
          break;
        case 'max':
          shift = at(reference, 'max') - at(bounds, 'max');
          break;
        case 'after':
          shift = at(reference, 'max') - at(bounds, 'min');
          break;
        case 'before':
          shift = at(reference, 'min') - at(bounds, 'max');
          break;
        default:
          return assertNever(mode);
      }
      const delta: [number, number, number] = [0, 0, 0];
      delta[index] = shift;
      translateWorld(draft, id, delta);
    }
    touch(draft);
  };
}

/** Pose les nœuds sur le sol (leur point le plus bas à y = 0). */
export function dropToFloor(ids: readonly NodeId[]): Recipe {
  return (draft) => {
    for (const id of ids) {
      translateWorld(draft, id, [0, -(computeBounds(draft, [id]).min[1] ?? 0), 0]);
    }
    touch(draft);
  };
}

/** Déplace des nœuds d'un vecteur monde (glisser dans la vue Blueprint, flèches clavier). */
export function moveNodes(ids: readonly NodeId[], delta: Vec3): Recipe {
  return (draft) => {
    for (const id of ids) translateWorld(draft, id, delta);
    touch(draft);
  };
}
