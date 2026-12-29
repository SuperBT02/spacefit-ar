import { z } from 'zod';

export const orgRoleSchema = z.enum(['owner', 'member']);
export type OrgRole = z.infer<typeof orgRoleSchema>;

/** Identifiant lisible d'une organisation, futur sous-domaine : 3 à 40 caractères. */
export const orgSlugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/);

/** `pending` : créé, pas encore activé par l'administrateur. `suspended` : gelé, rien n'est supprimé. */
export const orgStatusSchema = z.enum(['pending', 'active', 'suspended']);
export type OrgStatus = z.infer<typeof orgStatusSchema>;

export const organizationSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: orgSlugSchema,
  /** Rôle de l'utilisateur courant dans cette organisation. */
  role: orgRoleSchema,
  status: orgStatusSchema,
});
export type Organization = z.infer<typeof organizationSchema>;

export const createOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: orgSlugSchema,
});
export type CreateOrganizationRequest = z.infer<typeof createOrganizationRequestSchema>;

export const meResponseSchema = z.object({
  userId: z.uuid(),
  email: z.string().nullable(),
  organizations: z.array(organizationSchema),
  /** Administrateur de la plateforme : `none` pour tout le monde sauf lui. */
  admin: z.enum(['none', 'needs_second_factor', 'ok']),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/** En-tête qui désigne l'organisation active quand l'utilisateur en a plusieurs. */
export const ORG_HEADER = 'x-spacefit-org';
