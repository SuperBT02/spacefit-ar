/**
 * Exécuteur d'EditPlan (EF-30 à EF-33). TypeScript pur.
 *
 * L'IA ne modifie jamais un meuble : elle rend un plan, et c'est ici qu'il est vérifié puis
 * appliqué en entier, ou rejeté en entier. Rien n'est corrigé en route, ni arrondi au pas,
 * ni rabat dans les bornes : une cote que l'artisan n'a pas donnée ne doit jamais entrer dans
 * le meuble. Le résultat est un nouvel état ; l'état reçu n'est pas touché.
 *
 * Les réglages d'un modèle sont en centimètres (unité de saisie du configurateur). Toute
 * conversion d'unité passe par `core/units`.
 */
import { assertNever } from '../assertNever';
import { cm, mm, toCm } from '../units';

export type EditPlanOutcome = 'apply' | 'clarify' | 'refuse';
export type EditPlanUnit = 'mm' | 'cm' | 'm' | 'count' | 'bool';

/** Change un réglage. `relative` : écart à ajouter à la valeur actuelle, transmis tel quel par l'IA. */
export interface SetParamOperation {
  op: 'set_param';
  key: string;
  mode: 'absolute' | 'relative';
  value: number;
  unit: EditPlanUnit;
}

export interface SetFinishOperation {
  op: 'set_finish';
  finish_id: string;
}

/** Change la matière d'une pièce : la seule opération permise sur un fichier importé (EF-33). */
export interface SetPartMaterialOperation {
  op: 'set_part_material';
  part: string;
  material: string;
  finish?: string | undefined;
}

export type EditPlanOperation = SetParamOperation | SetFinishOperation | SetPartMaterialOperation;

export interface EditPlan {
  outcome: EditPlanOutcome;
  operations: readonly EditPlanOperation[];
  message: string;
}

export interface EditableParam {
  key: string;
  label: string;
  kind: 'length' | 'count' | 'toggle';
  /** Pas d'une cote, en cm. Sans objet pour un nombre ou une bascule. */
  step?: number | undefined;
}

export interface EditRange {
  min: number;
  max: number;
}

/** Meuble réglable : ses réglages, ses bornes croisées et ses finitions. */
export interface ParametricSubject {
  kind: 'parametric';
  params: readonly EditableParam[];
  finishIds: readonly string[];
  /** Bornes d'un réglage compte tenu des autres valeurs (cm, nombres, 0 ou 1). */
  range: (key: string, values: Readonly<Record<string, number>>) => EditRange;
  values: Readonly<Record<string, number>>;
  finishId: string;
}

/** Fichier importé : des pièces dont seule la matière peut changer. */
export interface AssetSubject {
  kind: 'asset';
  parts: readonly string[];
  /** Matières permises : la palette de l'atelier, ou toute la bibliothèque si elle est vide. */
  materials: readonly string[];
}

export type EditSubject = ParametricSubject | AssetSubject;

export type EditPlanError =
  | { code: 'operations_with_answer'; outcome: 'clarify' | 'refuse' }
  | { code: 'apply_without_operation' }
  | { code: 'asset_dimensions_locked'; op: 'set_param' | 'set_finish' }
  | { code: 'unsupported_operation'; op: EditPlanOperation['op'] }
  | { code: 'unknown_param'; key: string }
  | { code: 'unknown_finish'; finishId: string }
  | { code: 'unknown_part'; part: string }
  | { code: 'material_not_allowed'; part: string; material: string }
  | { code: 'duplicate'; target: string }
  | { code: 'unreadable_value'; key: string }
  | { code: 'wrong_unit'; key: string; expected: 'length' | 'count' | 'toggle'; unit: EditPlanUnit }
  | { code: 'off_step'; key: string; value: number; step: number }
  | { code: 'out_of_range'; key: string; value: number; min: number; max: number; touched: boolean };

export interface PartMaterialChange {
  part: string;
  material: string;
  finish?: string | undefined;
}

export type EditPlanResult =
  | { status: 'applied'; values: Readonly<Record<string, number>>; finishId: string; changedKeys: readonly string[] }
  | { status: 'materials'; changes: readonly PartMaterialChange[] }
  | { status: 'none'; outcome: 'clarify' | 'refuse' }
  | { status: 'rejected'; errors: readonly EditPlanError[] };

/** Décimales gardées en cm : le centième de millimètre, pour effacer le bruit des flottants (1,8 m = 180 cm). */
const CM_DECIMALS = 3;
const STEP_TOLERANCE = 1e-6;

/** Valeur d'une cote en cm, ou `null` si l'unité n'est pas une longueur. */
function lengthInCm(value: number, unit: EditPlanUnit): number | null {
  switch (unit) {
    case 'mm':
      return toCm(mm(value), CM_DECIMALS);
    case 'cm':
      return toCm(cm(value), CM_DECIMALS);
    case 'm':
      return toCm(value, CM_DECIMALS);
    case 'count':
    case 'bool':
      return null;
    default:
      return assertNever(unit);
  }
}

const tidy = (value: number): number => toCm(cm(value), CM_DECIMALS);

/** Vérifie un plan puis l'applique en entier, ou le rejette en entier. */
export function applyEditPlan(subject: EditSubject, plan: EditPlan): EditPlanResult {
  if (plan.outcome !== 'apply') {
    if (plan.operations.length > 0) return { status: 'rejected', errors: [{ code: 'operations_with_answer', outcome: plan.outcome }] };
    return { status: 'none', outcome: plan.outcome };
  }
  if (plan.operations.length === 0) return { status: 'rejected', errors: [{ code: 'apply_without_operation' }] };
  switch (subject.kind) {
    case 'parametric':
      return applyToParametric(subject, plan.operations);
    case 'asset':
      return applyToAsset(subject, plan.operations);
    default:
      return assertNever(subject);
  }
}

function applyToAsset(subject: AssetSubject, operations: readonly EditPlanOperation[]): EditPlanResult {
  const errors: EditPlanError[] = [];
  const changes: PartMaterialChange[] = [];
  const touched = new Set<string>();
  for (const operation of operations) {
    // Les cotes d'un fichier importé restent celles de l'original, qui sert à la fabrication.
    if (operation.op !== 'set_part_material') {
      errors.push({ code: 'asset_dimensions_locked', op: operation.op });
      continue;
    }
    if (!subject.parts.includes(operation.part)) {
      errors.push({ code: 'unknown_part', part: operation.part });
      continue;
    }
    if (touched.has(operation.part)) {
      errors.push({ code: 'duplicate', target: operation.part });
      continue;
    }
    touched.add(operation.part);
    if (!subject.materials.includes(operation.material)) {
      errors.push({ code: 'material_not_allowed', part: operation.part, material: operation.material });
      continue;
    }
    changes.push({ part: operation.part, material: operation.material, ...(operation.finish === undefined ? {} : { finish: operation.finish }) });
  }
  return errors.length > 0 ? { status: 'rejected', errors } : { status: 'materials', changes };
}

function applyToParametric(subject: ParametricSubject, operations: readonly EditPlanOperation[]): EditPlanResult {
  const errors: EditPlanError[] = [];
  const values: Record<string, number> = { ...subject.values };
  let finishId = subject.finishId;
  let finishSet = false;
  const touched = new Set<string>();

  for (const operation of operations) {
    if (operation.op === 'set_part_material') {
      // Un modèle réglable change de matières par ses finitions, pas pièce par pièce.
      errors.push({ code: 'unsupported_operation', op: operation.op });
      continue;
    }
    if (operation.op === 'set_finish') {
      if (finishSet) errors.push({ code: 'duplicate', target: 'finish' });
      finishSet = true;
      if (subject.finishIds.includes(operation.finish_id)) finishId = operation.finish_id;
      else errors.push({ code: 'unknown_finish', finishId: operation.finish_id });
      continue;
    }
    const param = subject.params.find((candidate) => candidate.key === operation.key);
    if (!param) {
      errors.push({ code: 'unknown_param', key: operation.key });
      continue;
    }
    if (touched.has(param.key)) {
      errors.push({ code: 'duplicate', target: param.key });
      continue;
    }
    touched.add(param.key);
    const current = values[param.key];
    if (!Number.isFinite(operation.value) || current === undefined) {
      errors.push({ code: 'unreadable_value', key: param.key });
      continue;
    }
    switch (param.kind) {
      case 'length': {
        const amount = lengthInCm(operation.value, operation.unit);
        if (amount === null) {
          errors.push({ code: 'wrong_unit', key: param.key, expected: 'length', unit: operation.unit });
          break;
        }
        const next = tidy(operation.mode === 'relative' ? current + amount : amount);
        const step = param.step ?? 1;
        if (Math.abs(next / step - Math.round(next / step)) > STEP_TOLERANCE) {
          errors.push({ code: 'off_step', key: param.key, value: next, step });
          break;
        }
        values[param.key] = next;
        break;
      }
      case 'count':
        if (operation.unit !== 'count' || !Number.isInteger(operation.value)) {
          errors.push({ code: 'wrong_unit', key: param.key, expected: 'count', unit: operation.unit });
          break;
        }
        values[param.key] = operation.mode === 'relative' ? current + operation.value : operation.value;
        break;
      case 'toggle':
        if (operation.unit !== 'bool' || operation.mode !== 'absolute' || (operation.value !== 0 && operation.value !== 1)) {
          errors.push({ code: 'wrong_unit', key: param.key, expected: 'toggle', unit: operation.unit });
          break;
        }
        values[param.key] = operation.value;
        break;
      default:
        assertNever(param.kind);
    }
  }

  // Bornes de TOUS les réglages sur l'état final : changer une cote peut rendre impossible un
  // réglage que le plan n'a pas touché (trop peu de travées pour la nouvelle largeur).
  if (errors.length === 0) {
    for (const param of subject.params) {
      const value = values[param.key];
      if (value === undefined) continue;
      const range = subject.range(param.key, values);
      if (value < range.min || value > range.max) {
        errors.push({ code: 'out_of_range', key: param.key, value, min: range.min, max: range.max, touched: touched.has(param.key) });
      }
    }
  }
  if (errors.length > 0) return { status: 'rejected', errors };
  const changedKeys = subject.params.map((param) => param.key).filter((key) => values[key] !== subject.values[key]);
  return { status: 'applied', values, finishId, changedKeys };
}
