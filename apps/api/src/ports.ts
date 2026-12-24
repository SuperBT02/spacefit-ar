import type { Creation, CreationSummary, Organization } from '@spacefit/contracts';

/**
 * Ports de l'API. Les routes ne connaissent que ces interfaces : Supabase en production
 * (`supabaseBackend`), une base en mémoire dans les tests (`memoryBackend`).
 */

export interface AuthUser {
  id: string;
  email: string | null;
}

export interface CreationWrite {
  id: string;
  name: string;
  schemaVersion: number;
  document: Record<string, unknown>;
  deleted: boolean;
}

export type CreateOrganizationResult =
  | { ok: true; organization: Organization }
  | { ok: false; reason: 'slug_taken' | 'limit_reached' };

/** Accès aux données AU NOM d'un utilisateur : chaque requête passe par la RLS avec sa session. */
export interface UserData {
  listOrganizations(): Promise<Organization[]>;
  createOrganization(input: { name: string; slug: string }): Promise<CreateOrganizationResult>;
  listCreations(orgId: string): Promise<CreationSummary[]>;
  getCreation(orgId: string, id: string): Promise<Creation | null>;
  /** `'exists'` si une création porte déjà cet identifiant dans l'organisation. */
  insertCreation(orgId: string, write: CreationWrite): Promise<Creation | 'exists'>;
  /** `null` si aucune ligne n'est à la révision attendue (modifiée ailleurs, ou absente). */
  updateCreation(orgId: string, write: CreationWrite, baseRevision: number): Promise<Creation | null>;
}

export interface Backend {
  /** Vérifie le jeton de session. `null` s'il est absent, expiré ou falsifié. */
  authenticate(token: string): Promise<AuthUser | null>;
  forUser(token: string, user: AuthUser): UserData;
}
