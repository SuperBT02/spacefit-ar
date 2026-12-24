import {
  apiErrorSchema,
  createOrganizationRequestSchema,
  meResponseSchema,
  organizationSchema,
  type ApiErrorCode,
  type CreateOrganizationRequest,
  type MeResponse,
  type Organization,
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

async function request<T>(schema: z.ZodType<T>, path: string, init: { method: string; body?: unknown }): Promise<T> {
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
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new ApiRequestError('network');
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = apiErrorSchema.safeParse(payload);
    throw new ApiRequestError(failure.success ? failure.data.error.code : 'internal');
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ApiRequestError('internal');
  return parsed.data;
}

export function fetchMe(): Promise<MeResponse> {
  return request(meResponseSchema, '/v1/me', { method: 'GET' });
}

export function createOrganization(input: CreateOrganizationRequest): Promise<Organization> {
  return request(organizationSchema, '/v1/organizations', { method: 'POST', body: createOrganizationRequestSchema.parse(input) });
}
