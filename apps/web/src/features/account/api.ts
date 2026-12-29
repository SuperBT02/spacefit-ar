import {
  apiErrorSchema,
  creationConflictSchema,
  creationSchema,
  listCreationsResponseSchema,
  meResponseSchema,
  ORG_HEADER,
  type ApiErrorCode,
  type Creation,
  type CreationSummary,
  type MeResponse,
} from '@spacefit/contracts';
import type { z } from 'zod';
import { readAccountEnv } from './env';
import { getSupabase } from './supabase';

/** Erreur renvoyée par l'API, avec son code stable. `network` : l'API n'a pas répondu. */
export class ApiRequestError extends Error {
  constructor(readonly code: ApiErrorCode | 'network') {
    super(code);
    this.name = 'ApiRequestError';
  }
}

export interface RequestInit {
  method: string;
  body?: unknown;
  /** Atelier actif : désigne l'une des adhésions de l'utilisateur, que l'API vérifie en base. */
  orgId?: string;
  /** Statuts d'erreur à rendre tels quels (corps compris) au lieu de lever une exception. */
  passThrough?: readonly number[];
}

interface Raw {
  status: number;
  payload: unknown;
}

export async function send(path: string, init: RequestInit): Promise<Raw> {
  const env = readAccountEnv();
  const session = (await getSupabase()?.auth.getSession())?.data.session;
  if (!env || !session) throw new ApiRequestError('unauthenticated');

  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}${path}`, {
      method: init.method,
      headers: {
        authorization: `Bearer ${session.access_token}`,
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(init.orgId === undefined ? {} : { [ORG_HEADER]: init.orgId }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new ApiRequestError('network');
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok && !init.passThrough?.includes(response.status)) {
    const failure = apiErrorSchema.safeParse(payload);
    throw new ApiRequestError(failure.success ? failure.data.error.code : 'internal');
  }
  return { status: response.status, payload };
}

export function parse<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ApiRequestError('internal');
  return parsed.data;
}

export async function request<T>(schema: z.ZodType<T>, path: string, init: RequestInit): Promise<T> {
  return parse(schema, (await send(path, init)).payload);
}

export function fetchMe(): Promise<MeResponse> {
  return request(meResponseSchema, '/v1/me', { method: 'GET' });
}

/**
 * Compte une connexion ou une ouverture de l'AR pour l'atelier. Une mesure d'usage : son échec
 * ne doit jamais gêner l'utilisateur, il est donc ignoré.
 */
export async function recordActivity(orgId: string, kind: 'sign_in' | 'ar_open'): Promise<void> {
  await send('/v1/activity', { method: 'POST', orgId, body: { kind } }).catch(() => undefined);
}

/* ── Créations de l'atelier ──────────────────────────────────────────────────────────── */

export async function listRemoteCreations(orgId: string): Promise<CreationSummary[]> {
  return (await request(listCreationsResponseSchema, '/v1/creations', { method: 'GET', orgId })).creations;
}

export async function getRemoteCreation(orgId: string, id: string): Promise<Creation | null> {
  const raw = await send(`/v1/creations/${encodeURIComponent(id)}`, { method: 'GET', orgId, passThrough: [404] });
  return raw.status === 404 ? null : parse(creationSchema, raw.payload);
}

export type PutCreationResult = { ok: true; creation: Creation } | { ok: false; current: Creation | null };

/** Envoie une création. Un refus pour révision dépassée n'est pas une erreur : il rend l'état du serveur. */
export async function putRemoteCreation(orgId: string, id: string, body: { baseRevision: number; document: Record<string, unknown>; deleted: boolean }): Promise<PutCreationResult> {
  const raw = await send(`/v1/creations/${encodeURIComponent(id)}`, { method: 'PUT', orgId, body, passThrough: [404, 409] });
  if (raw.status === 409) return { ok: false, current: parse(creationConflictSchema, raw.payload).current };
  if (raw.status === 404) return { ok: false, current: null };
  return { ok: true, creation: parse(creationSchema, raw.payload) };
}
