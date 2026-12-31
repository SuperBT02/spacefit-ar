import { z } from 'zod';

/**
 * EditPlan (EF-30 à EF-33) : ce que l'IA rend pour une demande écrite. Elle ne modifie rien
 * elle-même : `applyEditPlan` de `@spacefit/core/editplan` vérifie le plan puis l'applique en
 * entier, ou le rejette en entier.
 *
 * Les deux premières opérations ont exactement la forme éprouvée par l'essai des 20 demandes
 * (31/12/2026) : ne pas renommer un champ sans rejouer l'essai. Une cote porte toujours son
 * unité ; un écart (« rallonge de 20 cm ») est transmis tel quel, le calcul revient au programme.
 * Les bornes ne sont pas dans le schéma : c'est l'exécuteur qui les vérifie.
 */
export const EDIT_PLAN_VERSION = 1;

export const editPlanUnitSchema = z.enum(['mm', 'cm', 'm', 'count', 'bool']);

const identifierSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/);

export const setParamOperationSchema = z.strictObject({
  op: z.literal('set_param'),
  /** Clé du réglage, telle que donnée dans la fiche du meuble. */
  key: identifierSchema,
  /** `absolute` : nouvelle valeur. `relative` : écart à ajouter à la valeur actuelle. */
  mode: z.enum(['absolute', 'relative']),
  value: z.number().finite(),
  unit: editPlanUnitSchema,
});

export const setFinishOperationSchema = z.strictObject({
  op: z.literal('set_finish'),
  finish_id: identifierSchema,
});

/** Matière d'une pièce : la seule opération permise sur un fichier importé (EF-33). */
export const setPartMaterialOperationSchema = z.strictObject({
  op: z.literal('set_part_material'),
  part: z.string().min(1).max(40),
  material: identifierSchema,
  finish: identifierSchema.optional(),
});

export const editPlanOperationSchema = z.discriminatedUnion('op', [setParamOperationSchema, setFinishOperationSchema, setPartMaterialOperationSchema]);
export type EditPlanOperation = z.infer<typeof editPlanOperationSchema>;

export const editPlanSchema = z.strictObject({
  /** `apply` : demande claire et faisable. `clarify` : la question est dans `message`. `refuse` : la raison y est. */
  outcome: z.enum(['apply', 'clarify', 'refuse']),
  /** Vide sauf pour `apply`. */
  operations: z.array(editPlanOperationSchema).max(24),
  /** Une ou deux phrases pour l'artisan : les cotes changées avec leur unité, la question, ou la raison du refus. */
  message: z.string().trim().min(1).max(600),
});
export type EditPlan = z.infer<typeof editPlanSchema>;
