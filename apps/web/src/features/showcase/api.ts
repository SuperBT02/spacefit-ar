import {
  apiErrorSchema,
  assetFileResponseSchema,
  listQuotesResponseSchema,
  publicQuoteSchema,
  publicShowcaseItemResponseSchema,
  publicShowcaseSchema,
  quoteSchema,
  replyQuoteResponseSchema,
  requestQuoteResponseSchema,
  showcaseItemSchema,
  showcaseListResponseSchema,
  type AssetFileResponse,
  type PublicQuote,
  type PublicShowcase,
  type PublicShowcaseItemResponse,
  type PublishShowcaseItemRequest,
  type Quote,
  type ReplyQuoteRequest,
  type ReplyQuoteResponse,
  type RequestQuoteRequest,
  type ShowcaseItem,
  type ShowcaseListResponse,
} from '@spacefit/contracts';
import type { z } from 'zod';
import { ApiRequestError, parse, request } from '@/features/account/api';
import { readAccountEnv } from '@/features/account/env';

/* ── Atelier : session requise ───────────────────────────────────────────────────────── */

export const fetchShowcase = (orgId: string): Promise<ShowcaseListResponse> => request(showcaseListResponseSchema, '/v1/showcase', { method: 'GET', orgId });

export const publishItem = (orgId: string, body: PublishShowcaseItemRequest): Promise<ShowcaseItem> =>
  request(showcaseItemSchema, '/v1/showcase/items', { method: 'POST', orgId, body });

export const unpublishItem = (orgId: string, itemId: string): Promise<ShowcaseItem> =>
  request(showcaseItemSchema, `/v1/showcase/items/${itemId}`, { method: 'DELETE', orgId });

export async function fetchQuotes(orgId: string): Promise<Quote[]> {
  return (await request(listQuotesResponseSchema, '/v1/quotes', { method: 'GET', orgId })).quotes;
}

export const replyToQuote = (orgId: string, quoteId: string, body: ReplyQuoteRequest): Promise<ReplyQuoteResponse> =>
  request(replyQuoteResponseSchema, `/v1/quotes/${quoteId}/reply`, { method: 'POST', orgId, body });

export const archiveQuote = (orgId: string, quoteId: string): Promise<Quote> => request(quoteSchema, `/v1/quotes/${quoteId}/archive`, { method: 'POST', orgId });

/* ── Visiteur : aucune session ───────────────────────────────────────────────────────── */

/** Appel public : sans jeton. L'API ne rend que ce qu'un atelier actif a publié. */
async function publicRequest<T>(schema: z.ZodType<T>, path: string, body?: unknown): Promise<T> {
  const env = readAccountEnv();
  if (!env) throw new ApiRequestError('internal');
  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiRequestError('network');
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = apiErrorSchema.safeParse(payload);
    throw new ApiRequestError(failure.success ? failure.data.error.code : 'internal');
  }
  return parse(schema, payload);
}

export const fetchPublicShowcase = (slug: string): Promise<PublicShowcase> => publicRequest(publicShowcaseSchema, `/public/showcases/${encodeURIComponent(slug)}`);

export const fetchPublicItem = (slug: string, itemId: string): Promise<PublicShowcaseItemResponse> =>
  publicRequest(publicShowcaseItemResponseSchema, `/public/showcases/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}`);

export const requestQuote = (slug: string, itemId: string, body: RequestQuoteRequest): Promise<{ ok: true }> =>
  publicRequest(requestQuoteResponseSchema, `/public/showcases/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}/quotes`, body);

export const fetchPublicQuote = (token: string): Promise<PublicQuote> => publicRequest(publicQuoteSchema, `/public/quotes/${encodeURIComponent(token)}`);

/** Modèle converti d'un fichier importé contenu dans un meuble publié. Jamais l'original. */
export const getShowcaseAssetFile = (slug: string, itemId: string, assetId: string, kind: 'web' | 'mobile'): Promise<AssetFileResponse> =>
  publicRequest(assetFileResponseSchema, `/public/showcases/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}/assets/${encodeURIComponent(assetId)}/files/${kind}`);
