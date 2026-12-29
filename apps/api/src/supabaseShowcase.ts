import {
  brandSchema,
  workshopDomainSchema,
  logoFormatSchema,
  workshopBrandingSchema,
  publicQuoteSchema,
  publicShowcaseItemResponseSchema,
  publicShowcaseSchema,
  quoteSchema,
  showcaseItemSchema,
  showcaseListResponseSchema,
  workshopMaterialSchema,
} from '@spacefit/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { BrandingData, PublicData, ShowcaseData, ShowcaseFailure, ShowcaseResult, StoredAsset } from './ports';
import { storedAssetRow } from './supabaseAssets';

/** Codes levés par les fonctions de la vitrine (`infra/db`, migration « showcase »). */
const FAILURES: Record<string, ShowcaseFailure> = {
  SF404: 'not_found',
  SF002: 'creation_missing',
  SF005: 'stale',
  SF010: 'limit_reached',
  SF012: 'too_many',
  SF014: 'outside_palette',
  SF400: 'invalid',
  '23514': 'invalid',
  '23503': 'invalid',
  '23502': 'invalid',
  '22P02': 'invalid',
  '22003': 'invalid',
  '22001': 'invalid',
};

type Rpc = { data: unknown; error: { code?: string; message: string } | null };

/** Dates de la base ramenées à l'ISO, où qu'elles soient. `validUntil` reste un jour `AAAA-MM-JJ`. */
function isoDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(isoDates);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, typeof entry === 'string' && /At$/.test(key) ? new Date(entry).toISOString() : key === 'document' ? entry : isoDates(entry)]),
  );
}

async function call<T>(operation: string, rpc: PromiseLike<Rpc>, schema: z.ZodType<T>): Promise<ShowcaseResult<T>> {
  const { data, error } = await rpc;
  if (error) {
    const reason = error.code === undefined ? undefined : FAILURES[error.code];
    if (!reason) throw new Error(`${operation}: ${error.code ?? '?'} ${error.message}`);
    return { ok: false, reason };
  }
  return { ok: true, value: schema.parse(isoDates(data)) };
}

/** Lecture d'une fonction qui rend `null` quand il n'y a rien à montrer. */
async function read<T>(operation: string, rpc: PromiseLike<Rpc>, schema: z.ZodType<T>): Promise<T | null> {
  const { data, error } = await rpc;
  if (error) throw new Error(`${operation}: ${error.code ?? '?'} ${error.message}`);
  return data === null ? null : schema.parse(isoDates(data));
}

export function supabaseShowcase(client: SupabaseClient): ShowcaseData {
  return {
    list: (orgId) => read('showcaseList', client.rpc('showcase_list', { target_org: orgId }), showcaseListResponseSchema),
    publish: (orgId, publication) =>
      call(
        'publishShowcaseItem',
        client.rpc('publish_showcase_item', {
          target_org: orgId,
          target_creation: publication.creationId,
          expected_revision: publication.expectedRevision,
          item_name: publication.name,
          item_description: publication.description,
          width: publication.dimensions.width,
          depth: publication.dimensions.depth,
          height: publication.dimensions.height,
          options: publication.materialOptions,
          with_dimensions: publication.showDimensions,
          with_quotes: publication.acceptQuotes,
        }),
        showcaseItemSchema,
      ),
    unpublish: (itemId) => call('unpublishShowcaseItem', client.rpc('unpublish_showcase_item', { target_item: itemId }), showcaseItemSchema),
    quotes: (orgId) => read('quoteList', client.rpc('quote_list', { target_org: orgId }), z.array(quoteSchema)),
    reply: (quoteId, reply) =>
      call(
        'replyQuote',
        client.rpc('reply_quote', { target_quote: quoteId, reply: reply.message, amount: reply.amount, lead_time: reply.leadTime, valid_until: reply.validUntil }),
        z.object({ quote: quoteSchema, token: z.string(), workshop: z.string() }),
      ),
    updateQuote: (quoteId, change) =>
      call('updateQuote', client.rpc('update_quote', { target_quote: quoteId, archive: change.archive, linked_project: change.projectId }), quoteSchema),
    materials: (orgId) => read('workshopMaterials', client.rpc('workshop_materials', { target_org: orgId }), z.array(workshopMaterialSchema)),
    setMaterials: (orgId, materials) =>
      call('setWorkshopMaterials', client.rpc('set_workshop_materials', { target_org: orgId, items: materials }), z.array(workshopMaterialSchema)),
  };
}

export function supabaseBranding(client: SupabaseClient): BrandingData {
  return {
    get: (orgId) => read('workshopBranding', client.rpc('workshop_branding', { target_org: orgId }), workshopBrandingSchema),
    async set(orgId, primary, accent) {
      const { data, error } = await client.rpc('set_branding', { target_org: orgId, primary_color: primary, accent_color: accent });
      if (error?.code === 'SF404') return null;
      if (error?.code === '23514') return 'invalid';
      if (error) throw new Error(`setBranding: ${error.code} ${error.message}`);
      return brandSchema.parse(data);
    },
    async setLogo(orgId, format) {
      const { data, error } = await client.rpc('set_logo', { target_org: orgId, new_format: format });
      if (error?.code === 'SF404') return null;
      if (error) throw new Error(`setLogo: ${error.code} ${error.message}`);
      const row = brandSchema.extend({ key: z.string().nullable() }).parse(data);
      const { key, ...brand } = row;
      return { brand, key };
    },
    domain: (orgId) => read('workshopDomain', client.rpc('workshop_domain', { target_org: orgId }), workshopDomainSchema),
    async requestDomain(orgId, hostname) {
      const { data, error } = await client.rpc('request_domain', { target_org: orgId, new_hostname: hostname });
      if (error?.code === 'SF404') return 'forbidden';
      if (error?.code === 'SF013') return 'not_allowed';
      if (error?.code === '23505') return 'taken';
      if (error?.code === '23514') return 'invalid';
      if (error) throw new Error(`requestDomain: ${error.code} ${error.message}`);
      return workshopDomainSchema.parse(isoDates(data));
    },
  };
}

/** Lecture publique : le client anonyme, sans session. */
export function supabasePublic(anonymous: SupabaseClient): PublicData {
  return {
    showcase: (slug) => read('publicShowcase', anonymous.rpc('public_showcase', { org_slug: slug }), publicShowcaseSchema),
    item: (slug, itemId) => read('publicShowcaseItem', anonymous.rpc('public_showcase_item', { org_slug: slug, target_item: itemId }), publicShowcaseItemResponseSchema),
    async asset(slug, itemId, assetId): Promise<StoredAsset | null> {
      const { data, error } = await anonymous.rpc('public_showcase_asset', { org_slug: slug, target_item: itemId, target_asset: assetId });
      if (error) throw new Error(`publicShowcaseAsset: ${error.code} ${error.message}`);
      return data === null ? null : storedAssetRow.parse(data);
    },
    requestQuote: (slug, itemId, input) =>
      call(
        'publicRequestQuote',
        anonymous.rpc('public_request_quote', {
          org_slug: slug,
          target_item: itemId,
          requester_name: input.name,
          requester_email: input.email,
          request_message: input.message,
          space_width: input.space?.width ?? null,
          space_depth: input.space?.depth ?? null,
          space_height: input.space?.height ?? null,
          selection: input.selection,
        }),
        z.object({ id: z.string(), token: z.string(), workshop: z.string(), item: z.string(), ownerEmails: z.array(z.string()) }),
      ),
    quote: (token) => read('publicQuote', anonymous.rpc('public_quote', { token }), publicQuoteSchema),
    async host(hostname): Promise<string | null> {
      const { data, error } = await anonymous.rpc('public_showcase_host', { host: hostname });
      if (error) throw new Error(`publicShowcaseHost: ${error.code} ${error.message}`);
      return typeof data === 'string' ? data : null;
    },
    logo: (slug) => read('publicShowcaseLogo', anonymous.rpc('public_showcase_logo', { org_slug: slug }), z.object({ key: z.string(), format: logoFormatSchema })),
  };
}
