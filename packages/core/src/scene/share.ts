import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate';
import { createDocumentId } from './ids';
import type { BooleanOp, BoxFace, MaterialId, MaterialSpec, NodeId, PrimitiveShape, SceneDocument, SceneNode } from './types';
import { isSceneDocument } from './validate';

/**
 * Création encodée dans un lien : le document entier voyage dans l'adresse, sans serveur
 * ni compte. Format : `1.<base64url(deflate(JSON compact))>`.
 *
 * Le JSON compact retire tout ce qui se déduit (valeurs par défaut, dates) et renomme les
 * identifiants en `a`, `b`, `c`… : les identifiants aléatoires du Studio ne se compressent
 * pas, et un lien court tient dans un QR code.
 */

const VERSION = '1';
/** Garde-fou à la lecture : un lien forgé ne doit pas faire gonfler la mémoire. */
const MAX_PAYLOAD_CHARS = 120_000;
const MAX_JSON_BYTES = 2_000_000;

export class InvalidShareLinkError extends Error {
  constructor() {
    super('Ce lien de partage est incomplet ou illisible.');
    this.name = 'InvalidShareLinkError';
  }
}

export class UnshareableDocumentError extends Error {
  constructor() {
    super('Un meuble importé ne se partage pas par lien : passez par un projet client.');
    this.name = 'UnshareableDocumentError';
  }
}

/** Vrai si le document peut voyager dans un lien public (aucun fichier importé). */
export function isShareable(doc: SceneDocument): boolean {
  return !Object.values(doc.nodes).some((node) => node.kind === 'asset');
}

type Triple = [number, number, number];

interface PackedNode {
  i: string;
  n: string;
  /** Parent ; absent pour un nœud racine. */
  p?: string;
  /** Position, puis rotation et échelle si elles ne sont pas neutres. */
  t?: number[];
  /** `1` : masqué. */
  h?: 1;
  /** `1` : verrouillé. */
  l?: 1;
  /** Primitive : forme et matière. */
  s?: PrimitiveShape;
  m?: string;
  /** Groupe : enfants. */
  c?: string[];
  /** Opération booléenne : type, base, outils. */
  o?: BooleanOp;
  b?: string;
  x?: string[];
  /** Évidement : source, paroi, faces ouvertes. */
  e?: string;
  w?: number;
  f?: BoxFace[];
}

interface PackedDocument {
  n: string;
  r: string[];
  m: Record<string, MaterialSpec>;
  N: PackedNode[];
  /** Produit du catalogue dont la création dérive, s'il y en a un. */
  P?: string;
}

const isNeutral = (values: readonly number[], neutral: number): boolean => values.every((value) => value === neutral);

function shortId(index: number): string {
  return index.toString(36);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Encode un document pour le glisser dans une adresse (`?doc=…`). */
export function packDocument(doc: SceneDocument): string {
  // Un fichier importé vit dans le stockage de l'atelier, derrière un compte : un lien public ne
  // peut pas le porter. Il se montre par un projet client.
  if (!isShareable(doc)) throw new UnshareableDocumentError();
  const nodeIds = new Map<string, string>();
  const materialIds = new Map<string, string>();
  // Parcours en profondeur depuis les racines : seuls les nœuds atteignables sont partagés.
  const order: SceneNode[] = [];
  const visit = (id: NodeId): void => {
    const node = doc.nodes[id];
    if (!node || nodeIds.has(id)) return;
    nodeIds.set(id, shortId(nodeIds.size));
    order.push(node);
    if (node.kind === 'group') node.childIds.forEach(visit);
    else if (node.kind === 'boolean') [node.baseId, ...node.toolIds].forEach(visit);
    else if (node.kind === 'shell') visit(node.sourceId);
  };
  doc.rootIds.forEach(visit);

  const nodeRef = (id: string): string => nodeIds.get(id) ?? id;
  const materialRef = (id: string): string => {
    let short = materialIds.get(id);
    if (!short) {
      short = shortId(materialIds.size);
      materialIds.set(id, short);
    }
    return short;
  };

  const N = order.map((node): PackedNode => {
    const packed: PackedNode = { i: nodeRef(node.id), n: node.name };
    if (node.parentId !== null) packed.p = nodeRef(node.parentId);
    const { position, rotation, scale } = node.transform;
    const scaled = !isNeutral(scale, 1);
    const rotated = !isNeutral(rotation, 0);
    if (scaled) packed.t = [...position, ...rotation, ...scale];
    else if (rotated) packed.t = [...position, ...rotation];
    else if (!isNeutral(position, 0)) packed.t = [...position];
    if (!node.visible) packed.h = 1;
    if (node.locked) packed.l = 1;
    switch (node.kind) {
      case 'primitive':
        packed.s = node.shape;
        packed.m = materialRef(node.materialId);
        break;
      case 'group':
        packed.c = node.childIds.map(nodeRef);
        break;
      case 'boolean':
        packed.o = node.op;
        packed.b = nodeRef(node.baseId);
        packed.x = node.toolIds.map(nodeRef);
        break;
      case 'shell':
        packed.e = nodeRef(node.sourceId);
        packed.w = node.wall;
        packed.f = node.openFaces;
        break;
    }
    return packed;
  });

  const m: Record<string, MaterialSpec> = {};
  for (const [id, short] of materialIds) {
    const spec = doc.materials[id as MaterialId];
    if (spec) m[short] = spec;
  }

  const packed: PackedDocument = { n: doc.name, r: doc.rootIds.map(nodeRef), m, N };
  if (doc.meta.productId !== undefined) packed.P = doc.meta.productId;
  return `${VERSION}.${toBase64Url(deflateSync(strToU8(JSON.stringify(packed)), { level: 9 }))}`;
}

function inflateBounded(bytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const inflate = new Inflate((chunk) => {
    total += chunk.length;
    if (total > MAX_JSON_BYTES) throw new InvalidShareLinkError();
    chunks.push(chunk);
  });
  inflate.push(bytes, true);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

const triple = (values: readonly number[], start: number, fallback: number): Triple => [
  values[start] ?? fallback,
  values[start + 1] ?? fallback,
  values[start + 2] ?? fallback,
];

function unpackNode(packed: PackedNode): SceneNode | null {
  const values = Array.isArray(packed.t) ? packed.t : [];
  const base = {
    id: packed.i as NodeId,
    name: packed.n,
    parentId: (packed.p ?? null) as NodeId | null,
    transform: { position: triple(values, 0, 0), rotation: triple(values, 3, 0), scale: triple(values, 6, 1) },
    visible: packed.h !== 1,
    locked: packed.l === 1,
  };
  if (packed.s !== undefined && packed.m !== undefined) return { ...base, kind: 'primitive', shape: packed.s, materialId: packed.m as MaterialId };
  if (packed.c !== undefined) return { ...base, kind: 'group', childIds: packed.c as NodeId[] };
  if (packed.o !== undefined && packed.b !== undefined) {
    return { ...base, kind: 'boolean', op: packed.o, baseId: packed.b as NodeId, toolIds: (packed.x ?? []) as NodeId[] };
  }
  if (packed.e !== undefined && packed.w !== undefined) {
    return { ...base, kind: 'shell', sourceId: packed.e as NodeId, wall: packed.w, openFaces: packed.f ?? [] };
  }
  return null;
}

/**
 * Décode un document reçu par lien. Le contenu vient de l'extérieur : tout est validé
 * (`isSceneDocument`) avant d'être rendu, et la création reçoit un identifiant neuf.
 * @throws InvalidShareLinkError si le lien est tronqué, forgé ou d'une version inconnue.
 */
export function unpackDocument(payload: string): SceneDocument {
  try {
    const separator = payload.indexOf('.');
    if (separator < 0 || payload.slice(0, separator) !== VERSION || payload.length > MAX_PAYLOAD_CHARS) throw new InvalidShareLinkError();
    const packed = JSON.parse(strFromU8(inflateBounded(fromBase64Url(payload.slice(separator + 1))))) as Partial<PackedDocument>;
    if (typeof packed.n !== 'string' || !Array.isArray(packed.r) || !Array.isArray(packed.N) || typeof packed.m !== 'object' || packed.m === null) {
      throw new InvalidShareLinkError();
    }
    const nodes: Record<string, SceneNode> = {};
    for (const item of packed.N) {
      const node = typeof item === 'object' && item !== null && typeof item.i === 'string' && typeof item.n === 'string' ? unpackNode(item) : null;
      if (!node) throw new InvalidShareLinkError();
      nodes[node.id] = node;
    }
    const now = Date.now();
    const doc = {
      schemaVersion: 1,
      id: createDocumentId(),
      name: packed.n,
      rootIds: packed.r,
      nodes,
      materials: packed.m,
      meta: { source: 'studio', ...(typeof packed.P === 'string' && { productId: packed.P }), createdAt: now, updatedAt: now },
    };
    if (!isSceneDocument(doc)) throw new InvalidShareLinkError();
    return doc;
  } catch {
    throw new InvalidShareLinkError();
  }
}
