import { z } from 'zod';
import { orgRoleSchema, orgSlugSchema, orgStatusSchema } from './organizations';

/**
 * Espace admin de la plateforme (phase 4, EF-44). Ces formes ne portent que des compteurs et
 * des métadonnées : aucun document, aucun fichier d'un atelier.
 */

export const adminStatusSchema = z.enum(['none', 'needs_second_factor', 'ok']);
export type AdminStatus = z.infer<typeof adminStatusSchema>;

export const orgLimitsSchema = z.object({
  /** Conversions CAO par mois. */
  conversions: z.number().int().min(0).max(100_000),
  storageBytes: z.number().int().min(0).max(1_099_511_627_776),
  /** Meubles publiés dans la vitrine. */
  showcase: z.number().int().min(0).max(10_000),
  /** Projets qui ne sont pas encore en fabrication. */
  projects: z.number().int().min(0).max(100_000),
});
export type OrgLimits = z.infer<typeof orgLimitsSchema>;

/** Limites d'un atelier créé sans réglage particulier. */
export const DEFAULT_ORG_LIMITS: OrgLimits = { conversions: 20, storageBytes: 2 * 1024 ** 3, showcase: 10, projects: 30 };

export const adminOrganizationSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: orgSlugSchema,
  status: orgStatusSchema,
  createdAt: z.string(),
  limits: orgLimitsSchema,
  ownerEmail: z.string().nullable(),
  users: z.number().int(),
});
export type AdminOrganization = z.infer<typeof adminOrganizationSchema>;

export const adminMemberSchema = z.object({
  email: z.string().nullable(),
  role: orgRoleSchema,
  lastSeenAt: z.string().nullable(),
  /** Invité par l'administrateur, pas encore connecté. */
  pending: z.boolean(),
});

export const failedConversionSchema = z.object({
  at: z.string(),
  format: z.string(),
  sizeBytes: z.number(),
  status: z.string(),
  reason: z.string(),
});

export const adminOrganizationDetailSchema = adminOrganizationSchema.extend({
  usage: z.object({ conversions: z.number(), storageBytes: z.number(), projects: z.number() }),
  members: z.array(adminMemberSchema),
  failedConversions: z.array(failedConversionSchema),
  /** Fin de l'accès au contenu ouvert par cet administrateur, s'il court encore. */
  contentAccessUntil: z.string().nullable(),
});
export type AdminOrganizationDetail = z.infer<typeof adminOrganizationDetailSchema>;

export const adminCreateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: orgSlugSchema,
  ownerEmail: z.email().max(254),
  activate: z.boolean(),
  limits: orgLimitsSchema.optional(),
});
export type AdminCreateOrganizationRequest = z.infer<typeof adminCreateOrganizationRequestSchema>;

/** Ce qu'il est advenu de l'e-mail « Votre atelier est prêt ». */
export const adminInviteMailSchema = z.enum(['sent', 'skipped', 'failed']);
export const adminCreateOrganizationResponseSchema = z.object({ organization: adminOrganizationSchema, mail: adminInviteMailSchema });
export type AdminCreateOrganizationResponse = z.infer<typeof adminCreateOrganizationResponseSchema>;

export const adminSetStatusRequestSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().max(300).default(''),
});
export const adminInviteRequestSchema = z.object({ email: z.email().max(254), role: orgRoleSchema.default('member') });
export const adminReasonRequestSchema = z.object({ reason: z.string().trim().min(5).max(300) });

export const usageRowSchema = z.object({
  orgId: z.uuid(),
  orgName: z.string(),
  userId: z.uuid().nullable(),
  email: z.string().nullable(),
  role: orgRoleSchema.nullable(),
  conversions: z.number(),
  computeSeconds: z.number(),
  failedConversions: z.number(),
  storageBytes: z.number(),
  projects: z.number(),
  signIns: z.number(),
  arOpens: z.number(),
  showcaseViews: z.number(),
  quoteRequests: z.number(),
  conversionLimit: z.number(),
});
export type UsageRow = z.infer<typeof usageRowSchema>;

export const usagePeriodSchema = z.enum(['day', 'week', 'month']);
export type UsagePeriod = z.infer<typeof usagePeriodSchema>;

export const adminUsageResponseSchema = z.object({
  period: usagePeriodSchema,
  from: z.string(),
  to: z.string(),
  organizations: z.array(usageRowSchema),
  users: z.array(usageRowSchema),
});
export type AdminUsageResponse = z.infer<typeof adminUsageResponseSchema>;

export const adminOverviewSchema = z.object({
  organizations: z.object({ total: z.number(), active: z.number(), pending: z.number(), suspended: z.number() }),
  users: z.number(),
  guests: z.number(),
  conversionsThisMonth: z.number(),
  failedThisMonth: z.number(),
  computeSecondsThisMonth: z.number(),
  storageBytes: z.number(),
  projects: z.number(),
  series: z.array(z.object({ day: z.string(), conversions: z.number(), signIns: z.number(), showcaseViews: z.number(), quoteRequests: z.number() })),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

export const auditKindSchema = z.enum(['sign_in', 'account', 'limits', 'content_access']);
export type AuditKind = z.infer<typeof auditKindSchema>;

export const auditLineSchema = z.object({
  id: z.number(),
  at: z.string(),
  kind: auditKindSchema,
  orgId: z.uuid().nullable(),
  orgName: z.string().nullable(),
  detail: z.string(),
  reason: z.string(),
});
export type AuditLine = z.infer<typeof auditLineSchema>;
export const adminLogResponseSchema = z.object({ lines: z.array(auditLineSchema) });

/** Contenu d'un atelier ouvert avec un motif : des listes, jamais un document ni un fichier. */
export const adminContentSchema = z.object({
  until: z.string(),
  creations: z.array(z.object({ name: z.string(), updatedAt: z.string() })),
  projects: z.array(z.object({ title: z.string(), status: z.string(), updatedAt: z.string() })),
  assets: z.array(
    z.object({ name: z.string(), format: z.string(), sizeBytes: z.number(), status: z.string(), rejection: z.string().nullable(), createdAt: z.string() }),
  ),
});
export type AdminContent = z.infer<typeof adminContentSchema>;

/** Accès de l'administrateur au contenu d'un atelier, tels que son propriétaire les lit. */
export const contentAccessLogResponseSchema = z.object({
  lines: z.array(z.object({ at: z.string(), detail: z.string(), reason: z.string() })),
});

/** Activité déclarée par l'application pour l'atelier actif. */
export const recordActivityRequestSchema = z.object({ kind: z.enum(['sign_in', 'ar_open']) });

/* ── Assistant et rendus : limites par atelier, coût réel, plafond du mois (phase 5) ──── */

/** Les deux limites de la phase 5, réglées à la main comme les quatre autres. */
export const aiLimitsSchema = z.object({
  /** Demandes à l'assistant par mois. */
  assistant: z.number().int().min(0).max(100_000),
  /** Rendus photoréalistes par mois. */
  renders: z.number().int().min(0).max(100_000),
});
export type AiLimits = z.infer<typeof aiLimitsSchema>;

/** Limites d'un atelier créé sans réglage particulier. */
export const DEFAULT_AI_LIMITS: AiLimits = { assistant: 50, renders: 20 };

export const aiBudgetRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: orgStatusSchema,
  assistantLimit: z.number().int().nonnegative(),
  renderLimit: z.number().int().nonnegative(),
  /** Demandes comptées ce mois : réussies ou en cours, jamais les échecs. */
  assistantUsed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** Coût réel du mois en dollars, échecs facturés compris. */
  costUsd: z.number().nonnegative(),
});
export type AiBudgetRow = z.infer<typeof aiBudgetRowSchema>;

/** Dépense réelle du mois et usage par atelier. Des compteurs et des montants, aucun contenu. */
export const aiBudgetSchema = z.object({
  ceilingUsd: z.number().nonnegative(),
  spentUsd: z.number().nonnegative(),
  /** Vrai quand le plafond est atteint : l'assistant et les rendus sont arrêtés pour tous. */
  paused: z.boolean(),
  resumesAt: z.iso.datetime({ offset: true }),
  organizations: z.array(aiBudgetRowSchema),
});
export type AiBudget = z.infer<typeof aiBudgetSchema>;

export const aiCeilingRequestSchema = z.object({
  ceilingUsd: z.number().min(0).max(100_000),
  /** Motif, inscrit au journal. */
  reason: z.string().trim().min(5).max(300),
});
export type AiCeilingRequest = z.infer<typeof aiCeilingRequestSchema>;
