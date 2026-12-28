import { z } from 'zod';

/** Identifiant d'un `SceneDocument`, généré sur l'appareil. */
export const creationIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** Taille maximale d'un document synchronisé (octets du JSON). */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

export const creationSummarySchema = z.object({
  id: creationIdSchema,
  name: z.string(),
  schemaVersion: z.int().min(1),
  /** Compteur de modifications côté serveur : +1 à chaque écriture acceptée. */
  revision: z.int().min(1),
  updatedAt: z.iso.datetime({ offset: true }),
  /** Renseigné quand la création a été supprimée : les autres appareils l'effacent à leur tour. */
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type CreationSummary = z.infer<typeof creationSummarySchema>;

/** Le document voyage tel quel ; sa structure est vérifiée par `isSceneDocument` du cœur. */
export const creationSchema = creationSummarySchema.extend({
  document: z.record(z.string(), z.unknown()),
});
export type Creation = z.infer<typeof creationSchema>;

export const listCreationsResponseSchema = z.object({
  creations: z.array(creationSummarySchema),
});
export type ListCreationsResponse = z.infer<typeof listCreationsResponseSchema>;

export const putCreationRequestSchema = z.object({
  /** Révision serveur sur laquelle l'appareil a travaillé ; 0 pour une création jamais envoyée. */
  baseRevision: z.int().min(0),
  document: z.record(z.string(), z.unknown()),
  deleted: z.boolean().optional(),
});
export type PutCreationRequest = z.infer<typeof putCreationRequestSchema>;

/** Réponse 409 : l'écriture est refusée, voici l'état du serveur pour arbitrer. */
export const creationConflictSchema = z.object({
  error: z.object({ code: z.literal('conflict'), message: z.string() }),
  current: creationSchema,
});
export type CreationConflict = z.infer<typeof creationConflictSchema>;
