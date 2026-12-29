import type { ApiError, ApiErrorCode, Organization } from '@spacefit/contracts';
import type { Context } from 'hono';
import type { AuthUser, UserData } from './ports';

/** Variables posées par les garde-fous de `app.ts` et lues par les routes. */
export interface Env {
  Variables: {
    user: AuthUser;
    data: UserData;
    organizations: Organization[];
    org: Organization;
  };
}

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 500 | 503;

export function fail(c: Context, status: ErrorStatus, code: ApiErrorCode, message: string): Response {
  return c.json({ error: { code, message } } satisfies ApiError, status);
}

/** Corps JSON de la requête, ou `undefined` s'il est absent ou illisible. */
export async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}
