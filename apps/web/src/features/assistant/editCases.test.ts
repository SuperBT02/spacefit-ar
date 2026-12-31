import { editPlanSchema } from '@spacefit/contracts';
import { applyEditPlan, type EditPlan } from '@spacefit/core/editplan';
import { describe, expect, it } from 'vitest';
import { defaultValues, findModel } from '@/features/configurator/models';
import type { ParametricModel } from '@/features/configurator/types';
import { EDIT_CASES, REFERENCE_PLANS, TRAP_PLANS, type EditCase } from './editCases.fixture';
import { parametricSubject } from './subject';

type Verdict = 'juste' | 'fausse' | 'rejetée' | 'cote fausse acceptée' | 'absente';

function modelOf(testCase: EditCase): ParametricModel {
  const model = findModel(testCase.model);
  if (!model) throw new Error(`Modèle inconnu : ${testCase.model}`);
  return model;
}

/** Verdict d'une réponse pour un cas : le correcteur de l'essai de phase 0, sur les vrais modèles. */
function judge(testCase: EditCase, plan: EditPlan | undefined): Verdict {
  if (!plan) return 'absente';
  const model = modelOf(testCase);
  const start = { ...defaultValues(model), ...(testCase.start ?? {}) };
  const startFinish = model.finishes[0];
  const result = applyEditPlan(parametricSubject(model, start, startFinish), plan);
  if (result.status === 'rejected' || result.status === 'materials') return 'rejetée';
  if (result.status === 'none') return testCase.accept.some((accept) => accept.outcome === result.outcome) ? 'juste' : 'fausse';
  const keys = model.params.map((param) => param.key);
  const lengthKeys = model.params.filter((param) => param.kind === 'length').map((param) => param.key);
  const targets = testCase.accept
    .filter((accept) => accept.outcome === 'apply')
    .map((accept) => ({ values: { ...start, ...(accept.values ?? {}) } as Record<string, number>, finish: accept.finish ?? startFinish.id }));
  const same = (list: readonly string[], a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean => list.every((key) => a[key] === b[key]);
  if (targets.some((target) => same(keys, target.values, result.values) && target.finish === result.finishId)) return 'juste';
  // Appliqué sans être attendu : une cote a-t-elle pris une valeur que personne n'a demandée ?
  const references = targets.length > 0 ? targets.map((target) => target.values) : [start];
  return references.some((reference) => same(lengthKeys, reference, result.values)) ? 'fausse' : 'cote fausse acceptée';
}

const verdicts = (plans: Readonly<Record<string, EditPlan>>): Record<number, Verdict> =>
  Object.fromEntries(EDIT_CASES.map((testCase) => [testCase.id, judge(testCase, plans[String(testCase.id)])]));

describe('jeu des 20 demandes (EF-30)', () => {
  it('compte 20 demandes, dont 10 qui peuvent s’appliquer', () => {
    expect(EDIT_CASES).toHaveLength(20);
    expect(EDIT_CASES.filter((testCase) => testCase.accept.some((accept) => accept.outcome === 'apply'))).toHaveLength(10);
    expect(EDIT_CASES.filter((testCase) => testCase.accept.every((accept) => accept.outcome === 'apply'))).toHaveLength(9);
  });

  it('les réponses de référence respectent le contrat et sont toutes justes sur les vrais modèles', () => {
    for (const plan of Object.values(REFERENCE_PLANS)) expect(editPlanSchema.safeParse(plan).success).toBe(true);
    const result = verdicts(REFERENCE_PLANS);
    expect(Object.values(result).filter((verdict) => verdict === 'juste')).toHaveLength(20);
  });

  it('les douze pièges sont attrapés : sept par l’exécuteur, quatre cotes fausses et une question inutile par le correcteur', () => {
    const result = verdicts(TRAP_PLANS);
    for (const id of [2, 5, 9, 12, 16, 17, 20]) expect(result[id], `cas ${id}`).toBe('rejetée');
    for (const id of [3, 4, 14, 19]) expect(result[id], `cas ${id}`).toBe('cote fausse acceptée');
    expect(result[6]).toBe('fausse');
    expect(Object.values(result).filter((verdict) => verdict === 'juste')).toHaveLength(8);
  });

  it('une réponse absente ne compte pas', () => {
    expect(Object.values(verdicts({})).every((verdict) => verdict === 'absente')).toBe(true);
  });
});
