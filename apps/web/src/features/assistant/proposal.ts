import { computeExactBounds } from '@spacefit/core/csg/exactBounds';
import { applyEditPlan, type EditPlan } from '@spacefit/core/editplan';
import { cm, formatLength, type Dimensions } from '@spacefit/core/units';
import type { Finish } from '@/features/catalog/data/types';
import type { ParametricModel, ParamValues } from '@/features/configurator/types';
import { describeRejection } from './messages';
import { parametricSubject } from './subject';

export interface ProposalRow {
  label: string;
  before: string;
  after: string;
  /** Écart signé d'une cote ou d'un nombre ; vide pour une bascule ou une finition. */
  delta: string;
  changed: boolean;
}

export type Proposal =
  /** L'assistant demande une précision ou refuse : rien à appliquer. */
  | { kind: 'question' | 'refusal'; message: string }
  /** Le plan sort des bornes, du pas ou du modèle : écarté en entier, meuble intact. */
  | { kind: 'rejected'; message: string; reasons: readonly string[] }
  /** Changement prêt à être confirmé, avec les cotes mesurées avant et après (EF-31). */
  | { kind: 'change'; message: string; values: ParamValues; finish: Finish; rows: readonly ProposalRow[]; sizeBefore: Dimensions; sizeAfter: Dimensions };

const show = (kind: 'length' | 'count' | 'toggle', value: number): string => (kind === 'length' ? formatLength(cm(value)) : kind === 'toggle' ? (value === 1 ? 'Oui' : 'Non') : String(value));

function delta(kind: 'length' | 'count' | 'toggle', before: number, after: number): string {
  if (kind === 'toggle' || before === after) return '';
  const gap = after - before;
  const sign = gap > 0 ? '+' : '−';
  return kind === 'length' ? `${sign} ${formatLength(cm(Math.abs(gap)))}` : `${sign} ${Math.abs(gap)}`;
}

/** Cotes hors tout d'un réglage, mesurées sur le modèle construit (découpes comprises). */
export function measure(model: ParametricModel, values: ParamValues, finish: Finish): Dimensions {
  return computeExactBounds(model.build(values, finish.materials)).size;
}

/**
 * Passe le plan de l'assistant dans l'exécuteur, sur le vrai modèle, et prépare ce que
 * l'artisan relit avant de confirmer. Ne modifie rien : appliquer reste son geste.
 */
export function resolveProposal(model: ParametricModel, values: ParamValues, finish: Finish, plan: EditPlan): Proposal {
  const result = applyEditPlan(parametricSubject(model, values, finish), plan);
  if (result.status === 'none') return { kind: result.outcome === 'clarify' ? 'question' : 'refusal', message: plan.message };
  if (result.status === 'rejected') return { kind: 'rejected', message: plan.message, reasons: result.errors.map((error) => describeRejection(model, error)) };
  if (result.status === 'materials') return { kind: 'rejected', message: plan.message, reasons: ['La réponse de l’assistant n’est pas exploitable.'] };

  const nextFinish = model.finishes.find((candidate) => candidate.id === result.finishId) ?? finish;
  const rows: ProposalRow[] = model.params.map((param) => {
    const before = values[param.key] ?? 0;
    const after = result.values[param.key] ?? 0;
    return { label: param.label, before: show(param.kind, before), after: show(param.kind, after), delta: delta(param.kind, before, after), changed: before !== after };
  });
  rows.push({ label: 'Finition', before: finish.label, after: nextFinish.label, delta: '', changed: nextFinish.id !== finish.id });
  return {
    kind: 'change',
    message: plan.message,
    values: result.values,
    finish: nextFinish,
    rows,
    sizeBefore: measure(model, values, finish),
    sizeAfter: measure(model, result.values, nextFinish),
  };
}
