import { MATERIAL_FINISHES, MATERIAL_PRESETS } from './materials';
import type { NodeId, SceneDocument, SceneNode } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isTriple = (value: unknown): boolean => Array.isArray(value) && value.length === 3 && value.every(isNumber);
const isIdList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

const SHAPE_FIELDS: Record<string, readonly string[]> = {
  box: ['width', 'depth', 'height'],
  panel: ['width', 'depth', 'thickness'],
  cylinder: ['radius', 'height'],
  sphere: ['radius'],
  tube: ['outer', 'wall', 'length'],
};

/** Identifiants référencés par un nœud, ou `null` si sa structure est invalide. */
function nodeReferences(node: Record<string, unknown>): string[] | null {
  switch (node.kind) {
    case 'primitive': {
      const shape = node.shape;
      if (!isRecord(shape) || typeof shape.type !== 'string' || typeof node.materialId !== 'string') return null;
      const fields = SHAPE_FIELDS[shape.type];
      if (!fields || !fields.every((field) => isNumber(shape[field]) && (shape[field] as number) > 0)) return null;
      return [];
    }
    case 'group':
      return isIdList(node.childIds) ? node.childIds : null;
    case 'boolean':
      if (typeof node.baseId !== 'string' || !isIdList(node.toolIds)) return null;
      if (node.op !== 'union' && node.op !== 'subtract' && node.op !== 'intersect') return null;
      return [node.baseId, ...node.toolIds];
    case 'shell':
      if (typeof node.sourceId !== 'string' || !isNumber(node.wall) || !Array.isArray(node.openFaces)) return null;
      return [node.sourceId];
    case 'asset': {
      const size = node.size;
      if (typeof node.assetId !== 'string' || !UUID.test(node.assetId)) return null;
      if (typeof node.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(node.sha256)) return null;
      if (!isRecord(size) || ![size.width, size.depth, size.height].every((value) => isNumber(value) && value > 0)) return null;
      if (!isRecord(node.partMaterials) || !Object.values(node.partMaterials).every((value) => typeof value === 'string')) return null;
      return [];
    }
    default:
      return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Vérifie qu'une valeur inconnue (fichier importé, lien partagé) est un `SceneDocument`
 * cohérent : structure, types, et aucune référence vers un nœud ou une matière absents.
 * Un document invalide ferait planter le rendu ; on le refuse à l'entrée.
 */
export function isSceneDocument(value: unknown): value is SceneDocument {
  if (!isRecord(value) || (value.schemaVersion !== 1 && value.schemaVersion !== 2)) return false;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return false;
  if (!isIdList(value.rootIds) || !isRecord(value.nodes) || !isRecord(value.materials) || !isRecord(value.meta)) return false;

  const nodes = value.nodes;
  const materials = value.materials;
  for (const material of Object.values(materials)) {
    if (!isRecord(material) || typeof material.preset !== 'string' || !Object.hasOwn(MATERIAL_PRESETS, material.preset)) return false;
    if (material.finish !== undefined && !(typeof material.finish === 'string' && Object.hasOwn(MATERIAL_FINISHES, material.finish))) return false;
  }
  for (const [id, node] of Object.entries(nodes)) {
    if (!isRecord(node) || node.id !== id || typeof node.name !== 'string') return false;
    const transform = node.transform;
    if (!isRecord(transform) || !isTriple(transform.position) || !isTriple(transform.rotation) || !isTriple(transform.scale)) return false;
    const references = nodeReferences(node);
    if (!references || !references.every((reference) => reference in nodes)) return false;
    if (node.kind === 'primitive' && !((node.materialId as string) in materials)) return false;
    // Un fichier importé n'existe qu'en v2, et ses matières de pièce doivent exister.
    if (node.kind === 'asset') {
      if (value.schemaVersion !== 2) return false;
      if (!Object.values(node.partMaterials as Record<string, string>).every((materialId) => materialId in materials)) return false;
    }
  }
  return value.rootIds.every((id) => id in nodes);
}

/** Nombre de nœuds par type, utile pour résumer un document importé. */
export function summarizeDocument(doc: SceneDocument): Record<SceneNode['kind'], number> {
  const summary: Record<SceneNode['kind'], number> = { primitive: 0, group: 0, boolean: 0, shell: 0, asset: 0 };
  for (const id of Object.keys(doc.nodes) as NodeId[]) {
    const node = doc.nodes[id];
    if (node) summary[node.kind] += 1;
  }
  return summary;
}
