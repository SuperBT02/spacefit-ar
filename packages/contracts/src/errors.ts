import { z } from 'zod';

/** Codes d'erreur stables de l'API : l'interface s'appuie sur eux, jamais sur le message. */
export const API_ERROR_CODES = [
  'unauthenticated',
  'no_organization',
  'organization_required',
  'forbidden',
  'not_found',
  'invalid_request',
  'invalid_document',
  'conflict',
  'slug_taken',
  'limit_reached',
  // Projets clients (phase 2)
  'in_production',
  'not_ready',
  'creation_missing',
  'empty_document',
  'superseded',
  'does_not_fit',
  // Fichiers importés (phase 3)
  'unsupported_format',
  'file_too_large',
  'upload_missing',
  'quota_reached',
  'converter_unavailable',
  // Plateforme (phase 4)
  'organization_inactive',
  'reason_required',
  'too_many_requests',
  'unsupported_image',
  'domain_not_allowed',
  'domain_taken',
  // Assistant de cotes (phase 5)
  'assistant_quota_reached',
  'assistant_paused',
  'assistant_unavailable',
  // Rendus photoréalistes (phase 5)
  'render_quota_reached',
  'renders_paused',
  'renderer_unavailable',
  'render_mismatch',
  // Matières de l'atelier
  'material_not_in_palette',
  'internal',
] as const;

export const apiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: apiErrorCodeSchema,
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
