import type { EditPlanError } from '@spacefit/core/editplan';
import { assertNever } from '@spacefit/core/assertNever';
import { cm, formatLength } from '@spacefit/core/units';
import type { ParametricModel } from '@/features/configurator/types';

/** Textes de l'assistant de cotes. Les réglages d'un modèle sont en cm : l'affichage passe par `core/units`. */

const labelOf = (model: ParametricModel | null, key: string): string => model?.params.find((param) => param.key === key)?.label ?? key;
const isLength = (model: ParametricModel | null, key: string): boolean => model?.params.find((param) => param.key === key)?.kind === 'length';
const amount = (model: ParametricModel | null, key: string, value: number): string => (isLength(model, key) ? formatLength(cm(value)) : String(value));

/** Pourquoi le plan de l'assistant a été écarté, en une phrase pour l'artisan. `model` : absent pour un fichier importé. */
export function describeRejection(model: ParametricModel | null, error: EditPlanError): string {
  switch (error.code) {
    case 'off_step':
      return `« ${labelOf(model, error.key)} » se règle par pas de ${formatLength(cm(error.step))} : ${formatLength(cm(error.value))} n’est pas possible.`;
    case 'out_of_range':
      return error.touched
        ? `« ${labelOf(model, error.key)} » va de ${amount(model, error.key, error.min)} à ${amount(model, error.key, error.max)} : ${amount(model, error.key, error.value)} n’est pas possible.`
        : `Avec ces cotes, « ${labelOf(model, error.key)} » devrait aller de ${amount(model, error.key, error.min)} à ${amount(model, error.key, error.max)}, et vaut ${amount(model, error.key, error.value)}.`;
    case 'unknown_param':
      return `Ce modèle n’a pas de réglage « ${error.key} ».`;
    case 'unknown_finish':
      return 'Cette finition n’existe pas pour ce modèle.';
    case 'wrong_unit':
      return `L’unité donnée ne convient pas à « ${labelOf(model, error.key)} ».`;
    case 'unreadable_value':
      return `La valeur donnée pour « ${labelOf(model, error.key)} » est illisible.`;
    case 'duplicate':
      return 'Le même réglage est changé deux fois.';
    case 'asset_dimensions_locked':
      return 'Les cotes d’un fichier importé restent celles du fichier d’origine.';
    case 'material_not_allowed':
      return 'Cette matière ne fait pas partie de votre palette.';
    case 'unknown_part':
      return 'Cette pièce n’existe pas dans ce meuble.';
    case 'unsupported_operation':
    case 'operations_with_answer':
    case 'apply_without_operation':
      return 'La réponse de l’assistant n’est pas exploitable.';
    default:
      return assertNever(error);
  }
}

export const ASSISTANT_TEXT = {
  title: 'Demander une modification',
  intro: 'L’assistant propose, vous confirmez. Rien ne change tant que vous n’avez pas appliqué.',
  label: 'Votre demande',
  hint: 'Écrivez comme vous parlez, avec les unités. N’écrivez pas le nom de votre client.',
  send: 'Proposer la modification',
  sending: 'L’assistant réfléchit…',
  apply: 'Appliquer ces cotes',
  cancel: 'Annuler, garder le meuble',
  answerLabel: 'Votre réponse',
  answer: 'Répondre',
  keep: 'Ne rien changer',
  measured: 'Cotes hors tout mesurées sur les deux modèles, pas reprises de la réponse de l’assistant.',
  rejected: 'L’assistant a proposé un changement impossible. Rien n’a été modifié.',
  intact: 'Le meuble est intact.',
  applied: 'Modification appliquée.',
  assetIntro: 'Sur un fichier importé, l’assistant change les matières, pièce par pièce. Les cotes restent celles du fichier d’origine.',
  applyMaterials: 'Appliquer les matières',
  cancelMaterials: 'Annuler',
  materialsApplied: 'Matières appliquées.',
  disabled: 'L’assistant n’est pas disponible dans cet environnement.',
} as const;

export const counterText = (used: number, limit: number): string => `${used} ${used > 1 ? 'demandes' : 'demande'} sur ${limit} ce mois`;

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** Message d'un refus de l'API, par code. `resumesAt` : début du mois suivant. */
export function failureText(code: string, resumesAt: string | null): string {
  const until = resumesAt ? ` L’assistant reprend le ${dateFormat.format(new Date(resumesAt))}.` : '';
  switch (code) {
    case 'assistant_quota_reached':
      return `Limite du mois atteinte.${until} D’ici là, réglez les cotes à la main.`;
    case 'assistant_paused':
      return `L’assistant est en pause pour tous les ateliers.${until}`;
    case 'assistant_unavailable':
      return 'L’assistant n’a pas pu répondre. Cette demande n’est pas décomptée : réessayez.';
    case 'network':
      return 'Connexion impossible. Cette demande n’est pas décomptée : réessayez.';
    default:
      return 'La demande n’a pas abouti. Réessayez.';
  }
}
