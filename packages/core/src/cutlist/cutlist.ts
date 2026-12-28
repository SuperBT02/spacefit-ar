import type { BufferGeometry } from 'three';
import { assertNever } from '@spacefit/core/assertNever';
import { evaluateNode } from '@spacefit/core/csg/evaluate';
import {
  getNode,
  materialKey,
  resolveMaterial,
  type BoxFace,
  type MaterialId,
  type MaterialSpec,
  type NodeId,
  type PrimitiveNode,
  type SceneDocument,
  type ShellNode,
} from '@spacefit/core/scene';
import { round, type Meters } from '@spacefit/core/units';

/**
 * Fiche de débit : la liste des pièces à faire couper pour fabriquer une création.
 * Dérivée du document (comme la géométrie) : jamais stockée. Un caisson évidé devient
 * ses panneaux ; une pièce recoupée dans le Studio est listée à sa cote finale.
 */

export type PartKind = 'board' | 'block' | 'rod' | 'tube' | 'sphere';

/** Pourquoi une cote demande une attention particulière à la fabrication. */
export type PartNote = 'machined' | 'envelope' | 'hollowed';

export interface CutPart {
  /** Repère sur la fiche et le plan de découpe : A, B, C… */
  ref: string;
  name: string;
  quantity: number;
  kind: PartKind;
  /** Plus grande cote. Pour un cylindre ou un tube : sa longueur. */
  length: Meters;
  /** Deuxième cote. Pour un cylindre, un tube ou une sphère : le diamètre (ou le côté). */
  width: Meters;
  /** Épaisseur d'un panneau ou d'un bloc ; épaisseur de paroi d'un tube ; `null` sinon. */
  thickness: Meters | null;
  materialKey: string;
  materialLabel: string;
  materialColor: string;
  notes: PartNote[];
}

export interface BoardGroup {
  materialKey: string;
  materialLabel: string;
  thickness: Meters;
  /** Surface nette des panneaux (m²). */
  area: number;
  pieces: number;
}

export interface CutList {
  parts: CutPart[];
  /** Nombre total de pièces (quantités comprises). */
  pieceCount: number;
  boards: BoardGroup[];
  /** Surface nette de panneaux, toutes matières confondues (m²). */
  boardArea: number;
  /** Longueur de chant si tous les bords des panneaux sont plaqués (m). */
  edgeLength: Meters;
}

/** Au-delà de 5 cm d'épaisseur, une pièce est un bloc (massif, coussin…), pas un panneau. */
export const MAX_BOARD_THICKNESS: Meters = 0.05;

interface RawPart {
  name: string;
  kind: PartKind;
  length: number;
  width: number;
  thickness: number | null;
  material: MaterialSpec;
  notes: PartNote[];
}

const FALLBACK_MATERIAL: MaterialSpec = { preset: 'lacquer' };
const size = (value: number): number => round(value, 4);

function materialOf(doc: SceneDocument, id: MaterialId): MaterialSpec {
  return doc.materials[id] ?? FALLBACK_MATERIAL;
}

/** Pièce parallélépipédique : cotes triées, panneau ou bloc selon l'épaisseur. */
function boxPart(name: string, dims: readonly [number, number, number], material: MaterialSpec, notes: PartNote[] = []): RawPart {
  const [length = 0, width = 0, thickness = 0] = [...dims].map(Math.abs).sort((a, b) => b - a);
  return {
    name,
    kind: thickness <= MAX_BOARD_THICKNESS + 1e-9 ? 'board' : 'block',
    length: size(length),
    width: size(width),
    thickness: size(thickness),
    material,
    notes,
  };
}

function primitivePart(doc: SceneDocument, node: PrimitiveNode, notes: PartNote[] = []): RawPart {
  const material = materialOf(doc, node.materialId);
  const [sx, sy, sz] = node.transform.scale;
  const { shape } = node;
  switch (shape.type) {
    case 'box':
      return boxPart(node.name, [shape.width * sx, shape.height * sy, shape.depth * sz], material, notes);
    case 'panel':
      return boxPart(node.name, [shape.width * sx, shape.thickness * sy, shape.depth * sz], material, notes);
    case 'cylinder':
      return {
        name: node.name,
        kind: 'rod',
        length: size(shape.height * Math.abs(sy)),
        width: size(2 * Math.max(shape.radius, shape.radiusTop ?? shape.radius) * Math.abs(sx)),
        thickness: null,
        material,
        notes,
      };
    case 'tube':
      return {
        name: node.name,
        kind: 'tube',
        length: size(shape.length * Math.abs(sy)),
        width: size(shape.outer * Math.abs(sx)),
        thickness: size(shape.wall),
        material,
        notes,
      };
    case 'sphere':
      return { name: node.name, kind: 'sphere', length: size(2 * shape.radius), width: size(2 * shape.radius), thickness: null, material, notes };
    default:
      return assertNever(shape);
  }
}

/**
 * Un bloc évidé (« Vider ») est un caisson : on le débite en panneaux. Les côtés font toute
 * la hauteur, le dessus et le dessous s'insèrent entre eux, le fond et la façade s'insèrent
 * dans le cadre — l'assemblage le plus courant en panneau.
 */
function shellPanels(doc: SceneDocument, shell: ShellNode, source: PrimitiveNode): RawPart[] | null {
  const { shape } = source;
  if (shape.type !== 'box' && shape.type !== 'panel') return null;
  const [sx, sy, sz] = source.transform.scale;
  const W = Math.abs(shape.width * sx);
  const H = Math.abs((shape.type === 'box' ? shape.height : shape.thickness) * sy);
  const D = Math.abs(shape.depth * sz);
  const t = shell.wall;
  // Paroi trop épaisse pour laisser une cavité : ce n'est plus un caisson.
  if (t * 2 >= Math.min(W, H, D)) return null;
  const closed = (face: BoxFace) => !shell.openFaces.includes(face);
  const material = materialOf(doc, source.materialId);
  const sides = (closed('left') ? 1 : 0) + (closed('right') ? 1 : 0);
  const caps = (closed('top') ? 1 : 0) + (closed('bottom') ? 1 : 0);
  const parts: RawPart[] = [];
  const add = (name: string, a: number, b: number) => parts.push(boxPart(name, [a, b, t], material));
  if (closed('left')) add('Côté gauche', H, D);
  if (closed('right')) add('Côté droit', H, D);
  if (closed('top')) add('Dessus', W - sides * t, D);
  if (closed('bottom')) add('Dessous', W - sides * t, D);
  if (closed('back')) add('Fond', W - sides * t, H - caps * t);
  if (closed('front')) add('Façade', W - sides * t, H - caps * t);
  return parts;
}

/** Volume d'un maillage fermé (somme des tétraèdres signés). */
function meshVolume(geometry: BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  let volume = 0;
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    const ax = position.getX(a), ay = position.getY(a), az = position.getZ(a);
    const bx = position.getX(b), by = position.getY(b), bz = position.getZ(b);
    const cx = position.getX(c), cy = position.getY(c), cz = position.getZ(c);
    volume += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return Math.abs(volume) / 6;
}

/** Première primitive « porteuse » d'un sous-arbre : celle dont l'opération garde la matière. */
function leadPrimitive(doc: SceneDocument, id: NodeId): PrimitiveNode | null {
  const node = getNode(doc, id);
  switch (node.kind) {
    case 'primitive':
      return node;
    case 'boolean':
      return leadPrimitive(doc, node.baseId);
    case 'shell':
      return leadPrimitive(doc, node.sourceId);
    case 'group':
    case 'asset':
      return null;
    default:
      return assertNever(node);
  }
}

/**
 * Pièce issue d'une opération (coupe, évidement d'une forme quelconque) : sa cote finale est
 * celle de la boîte englobante du résultat. Si la matière ne remplit pas cette boîte, il
 * reste un usinage à faire, signalé sur la fiche.
 */
function evaluatedPart(doc: SceneDocument, id: NodeId, name: string, note: PartNote): RawPart | null {
  const lead = leadPrimitive(doc, id);
  if (!lead) return null;
  try {
    const { geometry } = evaluateNode(doc, id);
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box || box.isEmpty()) return null;
    const dims: [number, number, number] = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
    const full = meshVolume(geometry) >= dims[0] * dims[1] * dims[2] * 0.985;
    const round3d = lead.shape.type === 'cylinder' || lead.shape.type === 'tube' || lead.shape.type === 'sphere';
    if (round3d) return { ...primitivePart(doc, lead), name, notes: [note] };
    return boxPart(name, dims, materialOf(doc, lead.materialId), full ? [] : [note]);
  } catch {
    // Géométrie dégénérée : on liste la pièce d'origine, à vérifier.
    return { ...primitivePart(doc, lead), name, notes: ['envelope'] };
  }
}

function collect(doc: SceneDocument, id: NodeId, out: RawPart[]): void {
  const node = getNode(doc, id);
  if (!node.visible) return;
  switch (node.kind) {
    case 'primitive':
      out.push(primitivePart(doc, node));
      return;
    case 'group':
      for (const childId of node.childIds) collect(doc, childId, out);
      return;
    case 'shell': {
      const source = getNode(doc, node.sourceId);
      const panels = source.kind === 'primitive' ? shellPanels(doc, node, source) : null;
      if (panels) out.push(...panels);
      else {
        const part = evaluatedPart(doc, id, node.name, 'hollowed');
        if (part) out.push({ ...part, notes: ['hollowed'] });
      }
      return;
    }
    case 'boolean': {
      if (node.op === 'union') {
        // Fusion : les pièces restent à débiter une par une, puis à assembler.
        for (const childId of [node.baseId, ...node.toolIds]) collect(doc, childId, out);
        return;
      }
      const base = getNode(doc, node.baseId);
      if (base.kind === 'group') {
        collect(doc, node.baseId, out);
        return;
      }
      const part = evaluatedPart(doc, id, base.name, 'machined');
      if (part) out.push(part);
      return;
    }
    case 'asset':
      // Fichier importé : ses pièces ne sont pas reconnues, la fiche de débit vient de l'original.
      return;
    default:
      assertNever(node);
  }
}

/** « Côté gauche », « Tablette 2.1 », « Pied 3 » → « Côté », « Tablette », « Pied ». */
function baseName(name: string): string {
  const stripped = name
    .replace(/\s*[—-]\s*.*$/, '')
    .replace(/\s+[\d.]+$/, '')
    .replace(/\s+(gauche|droite?|avant|arrière|haute?|basse?|centrale?)$/i, '')
    .trim();
  return stripped || name;
}

/**
 * Nom d'une ligne de la fiche. Une pièce unique garde son nom complet (« Panneau arrière ») ;
 * des pièces regroupées prennent leur nom commun (« Côté », « Tablette »).
 */
function groupName(names: readonly string[]): string {
  const [first = ''] = names;
  if (names.length === 1) return first.replace(/\s+[\d.]+$/, '') || first;
  const bases = [...new Set(names.map(baseName))];
  return bases.length <= 2 ? bases.join(' / ') : `${bases[0]} / ${bases[1]}…`;
}

function refOf(index: number): string {
  let ref = '';
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) ref = String.fromCharCode(65 + (n % 26)) + ref;
  return ref;
}

const KIND_ORDER: Record<PartKind, number> = { board: 0, block: 1, tube: 2, rod: 3, sphere: 4 };

export function computeCutList(doc: SceneDocument): CutList {
  const raw: RawPart[] = [];
  for (const id of doc.rootIds) collect(doc, id, raw);

  // Pièces identiques (mêmes cotes, même matière, mêmes remarques) = une ligne, une quantité.
  const groups = new Map<string, { part: RawPart; names: string[]; quantity: number }>();
  for (const part of raw) {
    const key = [part.kind, part.length, part.width, part.thickness ?? '', materialKey(part.material), part.notes.join('+')].join('|');
    const group = groups.get(key);
    if (group) {
      group.quantity += 1;
      if (!group.names.includes(part.name)) group.names.push(part.name);
    } else {
      groups.set(key, { part, names: [part.name], quantity: 1 });
    }
  }

  const sorted = [...groups.values()].sort((a, b) => {
    const byKind = KIND_ORDER[a.part.kind] - KIND_ORDER[b.part.kind];
    if (byKind !== 0) return byKind;
    const byMaterial = materialKey(a.part.material).localeCompare(materialKey(b.part.material));
    if (byMaterial !== 0) return byMaterial;
    return b.part.length * b.part.width - a.part.length * a.part.width || b.part.length - a.part.length;
  });

  const parts: CutPart[] = sorted.map(({ part, names, quantity }, index) => {
    const material = resolveMaterial(part.material);
    return {
      ref: refOf(index),
      name: groupName(names),
      quantity,
      kind: part.kind,
      length: part.length,
      width: part.width,
      thickness: part.thickness,
      materialKey: materialKey(part.material),
      materialLabel: material.label,
      materialColor: material.color,
      notes: part.notes,
    };
  });

  const boardGroups = new Map<string, BoardGroup>();
  let edgeLength = 0;
  for (const part of parts) {
    if (part.kind !== 'board' || part.thickness === null) continue;
    const key = `${part.materialKey}|${part.thickness}`;
    const group = boardGroups.get(key) ?? { materialKey: part.materialKey, materialLabel: part.materialLabel, thickness: part.thickness, area: 0, pieces: 0 };
    group.area += part.length * part.width * part.quantity;
    group.pieces += part.quantity;
    boardGroups.set(key, group);
    edgeLength += 2 * (part.length + part.width) * part.quantity;
  }
  const boards = [...boardGroups.values()].map((group) => ({ ...group, area: round(group.area, 4) }));

  return {
    parts,
    pieceCount: parts.reduce((total, part) => total + part.quantity, 0),
    boards,
    boardArea: round(boards.reduce((total, group) => total + group.area, 0), 4),
    edgeLength: round(edgeLength, 3),
  };
}
