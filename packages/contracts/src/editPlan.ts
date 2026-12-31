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

/**
 * Fiche d'un meuble réglable, telle que l'IA la reçoit avec la demande : réglages, bornes du
 * moment, règles de fabrication, finitions. Cotes en cm, comme dans le configurateur. Aucune
 * donnée de personne : ni client, ni projet, ni atelier.
 */
export const furnitureSheetSchema = z.strictObject({
  /** Type d'objet, « Bibliothèque sur-mesure ». */
  kind: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  params: z
    .array(
      z.strictObject({
        key: identifierSchema,
        label: z.string().trim().min(1).max(60),
        kind: z.enum(['length', 'count', 'toggle']),
        value: z.number().finite(),
        min: z.number().finite(),
        max: z.number().finite(),
        /** Pas d'une cote, en cm. */
        step: z.number().positive().optional(),
      }),
    )
    .min(1)
    .max(24),
  rules: z.array(z.string().trim().min(1).max(240)).max(12),
  finishes: z.array(z.strictObject({ id: identifierSchema, label: z.string().trim().min(1).max(60) })).min(1).max(24),
  finishId: identifierSchema,
});
export type FurnitureSheet = z.infer<typeof furnitureSheetSchema>;

/** Demande écrite de l'artisan. `answerTo` : la demande d'origine, quand il répond à une question de l'assistant. */
export const editRequestSchema = z.strictObject({
  sheet: furnitureSheetSchema,
  request: z.string().trim().min(1).max(500),
  answerTo: z.string().trim().min(1).max(500).optional(),
});
export type EditRequest = z.infer<typeof editRequestSchema>;

/** Usage de l'assistant dans l'atelier actif. Des nombres de demandes, jamais un montant. */
export const assistantUsageSchema = z.object({
  limit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
  /** Vrai quand le plafond de la plateforme est atteint : l'assistant est en pause pour tous. */
  paused: z.boolean(),
  /** Début du mois suivant : la limite et la pause repartent de là. */
  resumesAt: z.iso.datetime({ offset: true }),
});
export type AssistantUsage = z.infer<typeof assistantUsageSchema>;

export const assistantStatusSchema = z.object({
  /** Faux quand cet environnement n'a pas d'assistant configuré. */
  enabled: z.boolean(),
  usage: assistantUsageSchema,
});
export type AssistantStatus = z.infer<typeof assistantStatusSchema>;

export const assistantEditRequestSchema = editRequestSchema.extend({
  /** Même clé pour une même demande : un nouvel essai ne la compte pas deux fois. */
  idempotencyKey: z.string().regex(/^[a-zA-Z0-9_-]{8,120}$/),
  /** Tâche dont l'artisan répond à la question : sa réponse n'est pas décomptée. */
  followUp: z.uuid().optional(),
});
export type AssistantEditRequest = z.infer<typeof assistantEditRequestSchema>;

export const assistantEditResponseSchema = z.object({
  task: z.uuid(),
  plan: editPlanSchema,
  usage: assistantUsageSchema,
});
export type AssistantEditResponse = z.infer<typeof assistantEditResponseSchema>;

/**
 * Fiche d'un fichier importé pour l'assistant (EF-33) : ses groupes de pièces et les matières
 * permises. Aucune cote : sur un fichier importé, l'assistant ne change que les matières.
 */
export const assetSheetSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  parts: z
    .array(
      z.strictObject({
        /** Identifiant du groupe dans cette fiche (`g1`, `g2`…), pas celui du fichier. */
        id: identifierSchema,
        name: z.string().trim().min(1).max(60),
        count: z.number().int().min(1).max(100_000),
        /** Nom de la matière déjà choisie, ou `null` si la pièce est en gris neutre. */
        material: z.string().trim().min(1).max(60).nullable(),
      }),
    )
    .min(1)
    .max(14),
  /** Matières permises : la palette de l'atelier, ou la bibliothèque si elle est vide. */
  materials: z.array(z.strictObject({ id: identifierSchema, label: z.string().trim().min(1).max(60) })).min(1).max(80),
});
export type AssetSheet = z.infer<typeof assetSheetSchema>;

export const assistantMaterialsRequestSchema = z.strictObject({
  sheet: assetSheetSchema,
  request: z.string().trim().min(1).max(500),
  idempotencyKey: z.string().regex(/^[a-zA-Z0-9_-]{8,120}$/),
});
export type AssistantMaterialsRequest = z.infer<typeof assistantMaterialsRequestSchema>;
