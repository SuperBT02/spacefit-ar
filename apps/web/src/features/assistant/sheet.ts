import type { FurnitureSheet } from '@spacefit/contracts';
import type { Finish } from '@/features/catalog/data/types';
import type { ParametricModel, ParamValues } from '@/features/configurator/types';

/**
 * Fiche d'un modèle réglable dans son état actuel, telle que l'assistant la reçoit : réglages,
 * bornes du moment, règles de fabrication, finitions. Rien d'autre ne part avec la demande :
 * ni client, ni projet, ni atelier.
 */
export function furnitureSheet(model: ParametricModel, values: ParamValues, finish: Finish): FurnitureSheet {
  return {
    kind: model.kind,
    name: model.name,
    params: model.params.map((param) => {
      const range = model.range(param.key, values);
      return {
        key: param.key,
        label: param.label,
        kind: param.kind,
        value: values[param.key] ?? 0,
        min: range.min,
        max: range.max,
        ...(param.kind === 'length' ? { step: param.step } : {}),
      };
    }),
    rules: [...model.rules],
    finishes: model.finishes.map((candidate) => ({ id: candidate.id, label: candidate.label })),
    finishId: finish.id,
  };
}
