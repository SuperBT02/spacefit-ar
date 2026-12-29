import type { MaterialOptions, MaterialRef, MaterialSelection } from '@spacefit/contracts';
import type { MaterialPresetId, MaterialSpec, SceneDocument } from '@spacefit/core/scene';
import { finishesFor, isMaterialFinishId, MATERIAL_FINISHES, MATERIAL_PRESETS } from '@spacefit/core/scene/materials';

/**
 * Passage entre les matières du document (`MaterialSpec`) et les références qui voyagent dans
 * l'API (`MaterialRef`). Une référence que le moteur ne connaît pas encore est ignorée à
 * l'affichage : le meuble garde alors sa matière d'origine.
 */

const isPreset = (key: string): key is MaterialPresetId => Object.hasOwn(MATERIAL_PRESETS, key);

export function refToSpec(ref: MaterialRef): MaterialSpec | null {
  if (!isPreset(ref.material)) return null;
  // Une finition inconnue, ou posée sur une matière qui n'en a pas, est ignorée.
  const finish = ref.finish && isMaterialFinishId(ref.finish) && finishesFor(ref.material).length > 0 ? ref.finish : undefined;
  return { preset: ref.material, ...(ref.tint ? { color: ref.tint } : {}), ...(finish ? { finish } : {}) };
}

export function specToRef(spec: MaterialSpec): MaterialRef {
  return { material: spec.preset, ...(spec.finish ? { finish: spec.finish } : {}), ...(spec.color ? { tint: spec.color } : {}) };
}

export const sameRef = (a: MaterialRef, b: MaterialRef): boolean => a.material === b.material && (a.finish ?? '') === (b.finish ?? '') && (a.tint ?? '').toLowerCase() === (b.tint ?? '').toLowerCase();

/** Nom lisible d'une matière : celui de la bibliothèque (et sa finition), sinon sa clé. */
export function refLabel(ref: MaterialRef): string {
  if (!isPreset(ref.material)) return ref.material;
  const finish = ref.finish && isMaterialFinishId(ref.finish) ? MATERIAL_FINISHES[ref.finish].label.toLowerCase() : null;
  return finish ? `${MATERIAL_PRESETS[ref.material].label}, ${finish}` : MATERIAL_PRESETS[ref.material].label;
}

/** Couleur de la pastille d'une matière. */
export function refSwatch(ref: MaterialRef): string {
  return ref.tint ?? (isPreset(ref.material) ? MATERIAL_PRESETS[ref.material].color : '#b8b8b8');
}

/** Parties d'un document : la clé de chaque matière (`bois`, `pieds`, `tissu`…) et sa matière actuelle. */
export function documentParts(doc: SceneDocument): { part: string; current: MaterialRef }[] {
  return Object.entries(doc.materials).map(([part, spec]) => ({ part, current: specToRef(spec) }));
}

/** Le document, avec pour chaque partie la matière choisie parmi les options proposées. */
export function withSelection(doc: SceneDocument, options: MaterialOptions, selection: MaterialSelection): SceneDocument {
  const entries = Object.entries(doc.materials).map(([part, spec]) => {
    const chosen = options[part]?.options[selection[part] ?? 0];
    return [part, (chosen ? refToSpec(chosen) : null) ?? spec] as const;
  });
  return { ...doc, materials: Object.fromEntries(entries) as SceneDocument['materials'] };
}

/** Résumé d'un choix déjà résolu : « Bois : Noyer · Pieds : Métal noir ». */
export function describeMaterials(materials: Record<string, MaterialRef>, labels: MaterialOptions = {}): string {
  return Object.entries(materials)
    .map(([part, ref]) => `${labels[part]?.label ?? part} : ${refLabel(ref)}`)
    .join(' · ');
}
