import { z } from 'zod';
import { brandSchema } from './brand';
import { creationIdSchema } from './creations';
import { orgSlugSchema } from './organizations';

/**
 * Projets clients (phase SaaS 2). Toutes les longueurs sont en MÈTRES, comme partout hors de
 * l'interface ; `null` = cote non renseignée.
 */

const timestamp = z.iso.datetime({ offset: true });

/** Longueur en mètres. La borne haute (100 m) arrête les fautes d'unité. */
export const lengthSchema = z.number().positive().max(100);

export const spaceSchema = z.object({
  width: lengthSchema.nullable(),
  depth: lengthSchema.nullable(),
  height: lengthSchema.nullable(),
});
export type Space = z.infer<typeof spaceSchema>;

export const doorSchema = z.object({
  width: lengthSchema.nullable(),
  height: lengthSchema.nullable(),
});
export type Door = z.infer<typeof doorSchema>;

export const dimensionsSchema = z.object({ width: lengthSchema, depth: lengthSchema, height: lengthSchema });

/** Cycle de vie d'un projet (docs/ARCHITECTURE.md §10.5). */
export const PROJECT_STATUSES = ['draft', 'shared', 'changes_requested', 'approved', 'survey_confirmed', 'in_production'] as const;
export const projectStatusSchema = z.enum(PROJECT_STATUSES);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

export const decisionSchema = z.enum(['approved', 'changes_requested']);
export type Decision = z.infer<typeof decisionSchema>;

export const projectSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  clientName: z.string(),
  status: projectStatusSchema,
  space: spaceSchema.nullable(),
  door: doorSchema.nullable(),
  /** Version que le client a approuvée ; vide dès qu'une nouvelle version est partagée. */
  approvedVersionId: z.uuid().nullable(),
  productionStartedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Project = z.infer<typeof projectSchema>;

export const projectSummarySchema = projectSchema.extend({
  variantCount: z.int().min(0),
  /** Création de la première variante : sert de vignette, rendue sur l'appareil. */
  coverCreationId: creationIdSchema.nullable(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const listProjectsResponseSchema = z.object({ projects: z.array(projectSummarySchema) });

/** Une version figée, sans son document. */
export const versionSummarySchema = z.object({
  id: z.uuid(),
  variantId: z.uuid(),
  number: z.int().min(1),
  note: z.string(),
  /** Empreinte SHA-256 du document figé. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  schemaVersion: z.int().min(1),
  /** Cotes hors-tout mesurées sur le document au moment où il a été figé. */
  dimensions: dimensionsSchema,
  createdAt: timestamp,
});
export type VersionSummary = z.infer<typeof versionSummarySchema>;

export const versionSchema = versionSummarySchema.extend({ document: z.record(z.string(), z.unknown()) });
export type Version = z.infer<typeof versionSchema>;

export const variantSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  creationId: creationIdSchema,
  creationName: z.string().nullable(),
  /** De la plus récente à la plus ancienne. */
  versions: z.array(versionSummarySchema),
});
export type Variant = z.infer<typeof variantSchema>;

export const guestSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  expiresAt: timestamp,
  revokedAt: timestamp.nullable(),
});
export type Guest = z.infer<typeof guestSchema>;

export const commentSchema = z.object({
  id: z.uuid(),
  versionId: z.uuid().nullable(),
  author: z.enum(['member', 'guest']),
  authorName: z.string(),
  body: z.string(),
  createdAt: timestamp,
});
export type ProjectComment = z.infer<typeof commentSchema>;

/** Preuve horodatée d'une décision du client. Ce n'est pas une signature électronique. */
export const approvalSchema = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  versionNumber: z.int().min(1),
  decision: decisionSchema,
  comment: z.string(),
  guestEmail: z.string(),
  sha256: z.string(),
  dimensions: dimensionsSchema,
  decidedAt: timestamp,
});
export type Approval = z.infer<typeof approvalSchema>;

export const surveySchema = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  space: spaceSchema.nullable(),
  door: doorSchema.nullable(),
  confirmedAt: timestamp,
});
export type Survey = z.infer<typeof surveySchema>;

export const projectDetailSchema = projectSchema.extend({
  variants: z.array(variantSchema),
  guests: z.array(guestSchema),
  comments: z.array(commentSchema),
  /** De la plus récente à la plus ancienne. */
  approvals: z.array(approvalSchema),
  survey: surveySchema.nullable(),
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

/* ── Requêtes de l'atelier ───────────────────────────────────────────────────────────── */

const title = z.string().trim().min(1).max(120);
const clientName = z.string().trim().max(120);

export const createProjectRequestSchema = z.object({
  title,
  clientName: clientName.default(''),
  space: spaceSchema.optional(),
  door: doorSchema.optional(),
});
export type CreateProjectRequest = z.input<typeof createProjectRequestSchema>;

export const updateProjectRequestSchema = z
  .object({ title, clientName, space: spaceSchema, door: doorSchema })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0);
export type UpdateProjectRequest = z.infer<typeof updateProjectRequestSchema>;

export const createVariantRequestSchema = z.object({
  label: z.string().trim().min(1).max(80),
  creationId: creationIdSchema,
});
export type CreateVariantRequest = z.infer<typeof createVariantRequestSchema>;

export const shareVersionRequestSchema = z.object({ note: z.string().trim().max(200).default('') });

export const inviteGuestRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  name: z.string().trim().max(120).default(''),
});
export type InviteGuestRequest = z.input<typeof inviteGuestRequestSchema>;

/** L'invité, et ce qu'il est advenu de l'e-mail d'invitation : parti, non configuré, ou refusé par le service. */
export const invitationOutcomeSchema = z.enum(['sent', 'skipped', 'failed']);
export type InvitationOutcome = z.infer<typeof invitationOutcomeSchema>;
export const inviteGuestResponseSchema = guestSchema.extend({ invitation: invitationOutcomeSchema });
export type InviteGuestResponse = z.infer<typeof inviteGuestResponseSchema>;

/** Nombre maximal d'invités par projet : l'invitation envoie un e-mail à une adresse saisie. */
export const MAX_GUESTS_PER_PROJECT = 10;

export const commentRequestSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  versionId: z.uuid().nullable().default(null),
});
export type CommentRequest = z.input<typeof commentRequestSchema>;

/** Cotes relevées sur place par l'artisan (EF-06). */
export const surveyRequestSchema = z.object({ space: spaceSchema, door: doorSchema });
export type SurveyRequest = z.infer<typeof surveyRequestSchema>;

/* ── Côté client final ───────────────────────────────────────────────────────────────── */

export const guestVariantSchema = z.object({ id: z.uuid(), label: z.string(), version: versionSchema });
export type GuestVariant = z.infer<typeof guestVariantSchema>;

/** Tout ce que le client voit de son projet, et rien d'autre de l'atelier. */
export const guestProjectSchema = z.object({
  project: z.object({
    id: z.uuid(),
    title: z.string(),
    status: projectStatusSchema,
    approvedVersionId: z.uuid().nullable(),
    space: spaceSchema.nullable(),
    door: doorSchema.nullable(),
  }),
  /** L'atelier, tel qu'il se présente : son nom, son adresse et sa marque (EF-41). */
  organization: z.object({ name: z.string(), slug: orgSlugSchema, brand: brandSchema }),
  guest: z.object({ email: z.string(), name: z.string(), expiresAt: timestamp }),
  /** Dernière version figée de chaque variante partagée. */
  variants: z.array(guestVariantSchema),
  comments: z.array(commentSchema),
  decision: z.object({ versionId: z.uuid(), decision: decisionSchema, decidedAt: timestamp }).nullable(),
});
export type GuestProject = z.infer<typeof guestProjectSchema>;

export const decisionRequestSchema = z
  .object({
    versionId: z.uuid(),
    decision: decisionSchema,
    comment: z.string().trim().max(2000).default(''),
  })
  // Demander un changement sans dire lequel ne sert à personne.
  .refine((request) => request.decision === 'approved' || request.comment.length > 0);
export type DecisionRequest = z.input<typeof decisionRequestSchema>;
