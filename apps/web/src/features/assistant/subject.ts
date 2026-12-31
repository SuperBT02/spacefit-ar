import type { ParametricSubject } from '@spacefit/core/editplan';
import type { Finish } from '@/features/catalog/data/types';
import type { ParametricModel, ParamValues } from '@/features/configurator/types';

/**
 * Un modèle réglable, vu par l'exécuteur d'EditPlan : ses réglages, ses bornes croisées et ses
 * finitions, dans l'état donné. Les définitions du configurateur restent la seule source.
 */
export function parametricSubject(model: ParametricModel, values: ParamValues, finish: Finish): ParametricSubject {
  return {
    kind: 'parametric',
    params: model.params.map((param) => ({
      key: param.key,
      label: param.label,
      kind: param.kind,
      ...(param.kind === 'length' ? { step: param.step } : {}),
    })),
    finishIds: model.finishes.map((candidate) => candidate.id),
    range: (key, current) => model.range(key, current),
    values,
    finishId: finish.id,
  };
}
