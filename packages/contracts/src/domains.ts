import { z } from 'zod';
import { orgSlugSchema } from './organizations';

/**
 * Adresse d'un atelier (EF-42) : son sous-domaine, toujours en service, et un domaine propre
 * facultatif, mis en service par l'administrateur pendant la phase de test.
 */

/** Nom d'hôte complet, en minuscules : `meubles.exemple.tn`. */
export const hostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(4)
  .max(253)
  .regex(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);

export const domainStatusSchema = z.enum(['pending', 'active']);

export const workshopDomainSchema = z.object({
  slug: orgSlugSchema,
  /** L'administrateur a ouvert le droit à un domaine propre pour cet atelier. */
  allowed: z.boolean(),
  domain: z.object({ hostname: z.string(), status: domainStatusSchema, requestedAt: z.string(), activatedAt: z.string().nullable() }).nullable(),
});
export type WorkshopDomain = z.infer<typeof workshopDomainSchema>;

export const workshopDomainResponseSchema = workshopDomainSchema.extend({
  /** Domaine de la plateforme sous lequel vivent les sous-domaines. `null` tant qu'il n'est pas choisi. */
  baseDomain: z.string().nullable(),
  /** Cible de l'enregistrement CNAME à créer chez le fournisseur du domaine. `null` : pas encore réglée. */
  cnameTarget: z.string().nullable(),
});
export type WorkshopDomainResponse = z.infer<typeof workshopDomainResponseSchema>;

export const requestDomainRequestSchema = z.object({ hostname: hostnameSchema.nullable() });

/**
 * Résultat de la lecture du DNS, faite par le serveur à l'instant : `ok` (le CNAME pointe vers
 * la cible), `missing` (aucun enregistrement), `wrong` (il pointe ailleurs), `not_configured`
 * (la plateforme n'a pas encore de cible), `unreachable` (le service DNS n'a pas répondu).
 */
export const domainCheckSchema = z.object({
  status: z.enum(['ok', 'missing', 'wrong', 'not_configured', 'unreachable']),
  hostname: z.string(),
  expected: z.string().nullable(),
  found: z.string().nullable(),
});
export type DomainCheck = z.infer<typeof domainCheckSchema>;

export const adminSetDomainRequestSchema = z.object({ allowed: z.boolean().optional(), status: domainStatusSchema.optional() });
export const publicHostResponseSchema = z.object({ slug: orgSlugSchema });
