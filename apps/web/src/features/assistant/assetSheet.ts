import type { AssetPart, AssetSheet, WorkshopMaterial } from '@spacefit/contracts';
import { applyEditPlan, type EditPlan } from '@spacefit/core/editplan';
import { getAssetNodes, isMaterialPresetId, MATERIAL_LIBRARY, MATERIAL_PRESETS, resolveMaterial, type MaterialPresetId, type SceneDocument } from '@spacefit/core/scene';
import { groupParts } from '@/features/assets/format';
import { describeRejection } from './messages';

/** Au-delà, la liste n'aide plus l'assistant, comme elle n'aide plus l'artisan (voir `PartMaterials`). */
const MAX_GROUPS = 14;

export interface AssetContext {
  sheet: AssetSheet;
  /** Pièces du fichier derrière chaque groupe de la fiche (`g1` → identifiants du modèle). */
  partIds: Readonly<Record<string, readonly string[]>>;
}

/**
 * Fiche d'un fichier importé pour l'assistant (EF-33) : groupes de pièces, matière déjà choisie,
 * et matières permises (la palette de l'atelier, ou la bibliothèque si elle est vide).
 * Aucune cote n'y figure : l'assistant ne peut pas en changer.
 */
export function assetContext(doc: SceneDocument, parts: readonly AssetPart[], palette: readonly WorkshopMaterial[]): AssetContext | null {
  const node = getAssetNodes(doc)[0];
  const groups = groupParts(parts).slice(0, MAX_GROUPS);
  if (!node || groups.length === 0) return null;
  const partIds: Record<string, readonly string[]> = {};
  const sheetParts = groups.map((group, index) => {
    const id = `g${index + 1}`;
    partIds[id] = group.partIds;
    const [first] = group.partIds.map((partId) => node.partMaterials[partId]);
    const spec = first === undefined ? undefined : doc.materials[first];
    return { id, name: group.name.slice(0, 60), count: group.partIds.length, material: spec ? resolveMaterial(spec).label : null };
  });
  const known = palette.filter((entry) => isMaterialPresetId(entry.material));
  const materials = known.length > 0 ? known.map((entry) => ({ id: entry.material, label: entry.label ?? MATERIAL_PRESETS[entry.material as MaterialPresetId].label })) : MATERIAL_LIBRARY.map((preset) => ({ id: preset.id, label: preset.label }));
  return { sheet: { name: doc.name.slice(0, 80) || 'Meuble importé', parts: sheetParts, materials }, partIds };
}

export interface MaterialRow {
  group: string;
  before: string;
  after: string;
  changed: boolean;
}

export type MaterialsProposal =
  | { kind: 'question' | 'refusal'; message: string }
  | { kind: 'rejected'; message: string; reasons: readonly string[] }
  | { kind: 'materials'; message: string; rows: readonly MaterialRow[]; changes: readonly { partIds: readonly string[]; preset: MaterialPresetId }[] };

const NEUTRAL = 'Gris neutre';

/** Vérifie le plan de matières sur la fiche, puis prépare ce que l'artisan relit. Ne modifie rien. */
export function resolveMaterialsProposal(context: AssetContext, plan: EditPlan): MaterialsProposal {
  const { sheet } = context;
  const result = applyEditPlan({ kind: 'asset', parts: sheet.parts.map((part) => part.id), materials: sheet.materials.map((material) => material.id) }, plan);
  if (result.status === 'none') return { kind: result.outcome === 'clarify' ? 'question' : 'refusal', message: plan.message };
  if (result.status === 'rejected') return { kind: 'rejected', message: plan.message, reasons: [...new Set(result.errors.map((error) => describeRejection(null, error)))] };
  if (result.status === 'applied') return { kind: 'rejected', message: plan.message, reasons: ['Les cotes d’un fichier importé restent celles du fichier d’origine.'] };

  const changes = result.changes.flatMap((change) => (isMaterialPresetId(change.material) ? [{ partIds: context.partIds[change.part] ?? [], preset: change.material }] : []));
  const rows = sheet.parts.map((part) => {
    const change = result.changes.find((candidate) => candidate.part === part.id);
    const after = change ? (sheet.materials.find((material) => material.id === change.material)?.label ?? change.material) : (part.material ?? NEUTRAL);
    return { group: part.name, before: part.material ?? NEUTRAL, after, changed: change !== undefined && after !== part.material };
  });
  return { kind: 'materials', message: plan.message, rows, changes };
}
