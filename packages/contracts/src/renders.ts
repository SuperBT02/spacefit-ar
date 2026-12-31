import { z } from 'zod';
import { uploadTargetSchema } from './assets';
import { assistantUsageSchema } from './editPlan';
import { dimensionsSchema } from './projects';

/**
 * Rendu photoréaliste (EF-34). La recette ne contient que des choix dans des listes : nos scripts
 * `bpy` la lisent, aucun code généré n'est exécuté. Le rendu ne redimensionne, ne déplace ni ne
 * retouche le meuble : le worker remesure le modèle reçu et refuse s'il diffère des cotes annoncées.
 */
export const RENDER_AMBIANCES = ['studio', 'living', 'workshop'] as const;
export const RENDER_ANGLES = ['three_quarter', 'front', 'detail'] as const;
export const RENDER_FORMATS = ['landscape', 'square', 'portrait'] as const;

export const renderRecipeSchema = z.strictObject({
  ambiance: z.enum(RENDER_AMBIANCES),
  angle: z.enum(RENDER_ANGLES),
  format: z.enum(RENDER_FORMATS),
});
export type RenderRecipe = z.infer<typeof renderRecipeSchema>;

/** Taille de l'image, en pixels, par format. */
export const RENDER_SIZES: Record<RenderRecipe['format'], { width: number; height: number }> = {
  landscape: { width: 1600, height: 1200 },
  square: { width: 1400, height: 1400 },
  portrait: { width: 1200, height: 1600 },
};

/** Écart admis entre les cotes annoncées et celles que le worker remesure sur le modèle reçu (m). */
export const RENDER_TOLERANCE_M = 0.001;

/** Taille maximale du modèle envoyé pour un rendu. */
export const MAX_RENDER_MODEL_BYTES = 60 * 1024 * 1024;

export const renderStateSchema = z.enum(['queued', 'succeeded', 'failed', 'expired']);
export type RenderState = z.infer<typeof renderStateSchema>;

export const renderSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  recipe: renderRecipeSchema,
  dimensions: dimensionsSchema,
  state: renderStateSchema,
  /** Raison d'un échec, en code : `dimension_mismatch`, `renderer_unavailable`, `deadline exceeded`… */
  error: z.string(),
  sizeBytes: z.number().int().positive().nullable(),
  /** Version figée à laquelle le rendu est joint : le client invité de ce projet le voit. */
  versionId: z.uuid().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  finishedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type Render = z.infer<typeof renderSchema>;

/** Usage des rendus dans l'atelier actif : même forme que pour l'assistant, jamais un montant. */
export const renderUsageSchema = assistantUsageSchema;
export type RenderUsage = z.infer<typeof renderUsageSchema>;

export const listRendersResponseSchema = z.object({
  /** Faux quand cet environnement n'a pas de moteur de rendu configuré. */
  enabled: z.boolean(),
  usage: renderUsageSchema,
  renders: z.array(renderSchema),
});
export type ListRendersResponse = z.infer<typeof listRendersResponseSchema>;

export const createRenderRequestSchema = z.strictObject({
  label: z.string().trim().min(1).max(120),
  recipe: renderRecipeSchema,
  /** Cotes hors tout du meuble, en mètres, mesurées sur le modèle par l'application. */
  dimensions: dimensionsSchema,
  /** Taille du modèle GLB qui va être envoyé. */
  sizeBytes: z.number().int().positive().max(MAX_RENDER_MODEL_BYTES),
  /** Même clé pour une même demande : un nouvel essai ne la compte pas deux fois. */
  idempotencyKey: z.string().regex(/^[a-zA-Z0-9_-]{8,120}$/),
});
export type CreateRenderRequest = z.infer<typeof createRenderRequestSchema>;

/** Le rendu est réservé : le navigateur envoie le modèle à `upload`, puis appelle `start`. */
export const createRenderResponseSchema = z.object({ render: renderSchema, upload: uploadTargetSchema, usage: renderUsageSchema });
export type CreateRenderResponse = z.infer<typeof createRenderResponseSchema>;

export const renderFileResponseSchema = z.object({ url: z.url(), expiresAt: z.iso.datetime({ offset: true }), sizeBytes: z.number().int().positive() });
export type RenderFileResponse = z.infer<typeof renderFileResponseSchema>;

/** Ce que l'API remet au worker de rendu. Des liens signés de courte durée, aucune identité. */
export const renderJobPayloadSchema = z.object({
  kind: z.literal('render'),
  renderId: z.uuid(),
  recipe: renderRecipeSchema,
  size: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  dimensions: dimensionsSchema,
  toleranceM: z.number().positive(),
  input: z.object({ url: z.url() }),
  output: z.object({ url: z.url(), headers: z.record(z.string(), z.string()) }),
  callbackUrl: z.url(),
  callbackSecret: z.string().min(16),
  deadlineAt: z.iso.datetime({ offset: true }),
});
export type RenderJobPayload = z.infer<typeof renderJobPayloadSchema>;

/** Résultat rendu par le worker. `measured` : cotes relues sur le modèle, en mètres. */
export const renderReportSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), measured: dimensionsSchema, computeSeconds: z.number().min(0).max(86_400) }),
  z.object({ ok: z.literal(false), reason: z.string().trim().min(1).max(60), computeSeconds: z.number().min(0).max(86_400).optional() }),
]);
export type RenderReport = z.infer<typeof renderReportSchema>;

/** Joint un rendu réussi à une version figée (ou l'en détache avec `null`). */
export const attachRenderRequestSchema = z.strictObject({ versionId: z.uuid().nullable() });
export type AttachRenderRequest = z.infer<typeof attachRenderRequestSchema>;

/** Ce que le client invité voit d'un rendu : ni nom d'atelier, ni état, ni coût. */
export const guestRenderSchema = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  recipe: renderRecipeSchema,
  dimensions: dimensionsSchema,
  sizeBytes: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type GuestRender = z.infer<typeof guestRenderSchema>;

export const guestRendersResponseSchema = z.object({ renders: z.array(guestRenderSchema) });
export type GuestRendersResponse = z.infer<typeof guestRendersResponseSchema>;
