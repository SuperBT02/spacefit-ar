import { z } from 'zod';
import { brandSchema } from './brand';
import { materialOptionsSchema, materialSelectionSchema, resolvedMaterialsSchema } from './materials';
import { orgSlugSchema } from './organizations';
import { dimensionsSchema } from './projects';

/**
 * Vitrine publique d'un atelier et demandes de devis (phase 4). Longueurs en mètres.
 * Aucun prix sur un meuble : le seul montant est celui que l'artisan écrit dans sa réponse.
 */


/* ── Côté atelier ────────────────────────────────────────────────────────────────────── */

export const showcaseItemSchema = z.object({
  id: z.uuid(),
  creationId: z.string(),
  name: z.string(),
  description: z.string(),
  dimensions: dimensionsSchema,
  materialOptions: materialOptionsSchema,
  showDimensions: z.boolean(),
  acceptQuotes: z.boolean(),
  /** Vide : retiré de la vitrine. */
  publishedAt: z.string().nullable(),
  /** Révision de la création copiée dans la vitrine. Une révision plus récente : « à mettre à jour ». */
  creationRevision: z.number().int(),
  updatedAt: z.string(),
  newQuotes: z.number().int(),
});
export type ShowcaseItem = z.infer<typeof showcaseItemSchema>;

export const showcaseListResponseSchema = z.object({
  /** Nombre maximal de meubles publiés, réglé par l'administrateur. */
  limit: z.number().int(),
  slug: orgSlugSchema,
  items: z.array(showcaseItemSchema),
});
export type ShowcaseListResponse = z.infer<typeof showcaseListResponseSchema>;

export const publishShowcaseItemRequestSchema = z.object({
  creationId: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(''),
  materialOptions: materialOptionsSchema.default({}),
  showDimensions: z.boolean().default(true),
  acceptQuotes: z.boolean().default(true),
});
export type PublishShowcaseItemRequest = z.input<typeof publishShowcaseItemRequestSchema>;

export const quoteStatusSchema = z.enum(['new', 'answered', 'archived']);
export type QuoteStatus = z.infer<typeof quoteStatusSchema>;

export const quoteReplySchema = z.object({
  message: z.string(),
  /** Montant écrit par l'artisan, avec sa devise. Vide : pas de montant. */
  amount: z.string(),
  leadTime: z.string(),
  validUntil: z.string().nullable(),
  repliedAt: z.string(),
});

export const quoteSchema = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  itemName: z.string(),
  itemDimensions: dimensionsSchema,
  creationId: z.string(),
  name: z.string(),
  email: z.string(),
  message: z.string(),
  /** Emplacement saisi par le visiteur : une indication, à vérifier sur place (EF-06). */
  space: dimensionsSchema.nullable(),
  materialSelection: resolvedMaterialsSchema,
  status: quoteStatusSchema,
  createdAt: z.string(),
  reply: quoteReplySchema.nullable(),
  /** Projet ouvert pour ce client, s'il a été invité. */
  projectId: z.uuid().nullable(),
});
export type Quote = z.infer<typeof quoteSchema>;
export const listQuotesResponseSchema = z.object({ quotes: z.array(quoteSchema) });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const replyQuoteRequestSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  amount: z.string().trim().max(40).default(''),
  leadTime: z.string().trim().max(60).default(''),
  validUntil: day.nullable().default(null),
  /** Ouvre un projet au nom du client et l'invite : essai chez lui à taille réelle, 30 jours. */
  invite: z.boolean().default(false),
});
export type ReplyQuoteRequest = z.input<typeof replyQuoteRequestSchema>;

export const replyQuoteResponseSchema = z.object({
  quote: quoteSchema,
  /** Ce qu'il est advenu de l'e-mail de réponse. */
  mail: z.enum(['sent', 'skipped', 'failed']),
  /** `invited` : projet ouvert et client invité. `failed` : la réponse est partie, pas l'invitation. */
  invitation: z.enum(['invited', 'not_requested', 'failed']),
  /** Lien de suivi à transmettre soi-même si l'e-mail n'est pas parti. */
  link: z.string().nullable(),
});
export type ReplyQuoteResponse = z.infer<typeof replyQuoteResponseSchema>;

/* ── Côté visiteur, sans compte ──────────────────────────────────────────────────────── */

export const publicShowcaseItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  /** Vide si l'artisan a choisi de ne pas afficher les cotes. */
  dimensions: dimensionsSchema.nullable(),
  materialOptions: materialOptionsSchema,
  acceptQuotes: z.boolean(),
  publishedAt: z.string(),
  schemaVersion: z.number().int(),
  document: z.record(z.string(), z.unknown()),
});
export type PublicShowcaseItem = z.infer<typeof publicShowcaseItemSchema>;

export const publicShowcaseSchema = z.object({ slug: orgSlugSchema, name: z.string(), brand: brandSchema, items: z.array(publicShowcaseItemSchema) });
export type PublicShowcase = z.infer<typeof publicShowcaseSchema>;

export const publicShowcaseItemResponseSchema = z.object({ slug: orgSlugSchema, workshop: z.string(), brand: brandSchema, item: publicShowcaseItemSchema });
export type PublicShowcaseItemResponse = z.infer<typeof publicShowcaseItemResponseSchema>;

export const requestQuoteRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  message: z.string().trim().max(1500).default(''),
  space: dimensionsSchema.nullable().default(null),
  selection: materialSelectionSchema.default({}),
  /** Champ piège, invisible : un robot le remplit, une personne non. Toute valeur fait ignorer la demande. */
  website: z.string().max(200).default(''),
});
export type RequestQuoteRequest = z.input<typeof requestQuoteRequestSchema>;
export const requestQuoteResponseSchema = z.object({ ok: z.literal(true) });

export const publicQuoteSchema = quoteSchema.omit({ email: true, creationId: true }).extend({ slug: orgSlugSchema, workshop: z.string(), brand: brandSchema });
export type PublicQuote = z.infer<typeof publicQuoteSchema>;
