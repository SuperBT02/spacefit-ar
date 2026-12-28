import { creationSchema, creationSummarySchema, orgRoleSchema, type Creation, type CreationSummary, type Organization } from '@spacefit/contracts';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { AuthUser, Backend, CreateOrganizationResult, CreationWrite, UserData } from './ports';
import { supabaseAssets, supabaseWorker } from './supabaseAssets';
import { supabaseProjects } from './supabaseProjects';

export interface SupabaseConfig {
  url: string;
  /** Clé publique (« publishable »). L'API n'utilise JAMAIS la clé de service pour les données d'un client. */
  publishableKey: string;
}

/* Lignes telles que PostgREST les renvoie : validées avant d'entrer dans l'API. */

const SUMMARY_COLUMNS = 'id, name, schema_version, revision, updated_at, deleted_at';
const CREATION_COLUMNS = `${SUMMARY_COLUMNS}, document`;

const summaryRowSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    schema_version: z.number(),
    revision: z.number(),
    updated_at: z.string(),
    deleted_at: z.string().nullable(),
  })
  .transform((row): CreationSummary => creationSummarySchema.parse(toSummary(row)));

const creationRowSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    schema_version: z.number(),
    revision: z.number(),
    updated_at: z.string(),
    deleted_at: z.string().nullable(),
    document: z.record(z.string(), z.unknown()),
  })
  .transform((row): Creation => creationSchema.parse({ ...toSummary(row), document: row.document }));

function toSummary(row: { id: string; name: string; schema_version: number; revision: number; updated_at: string; deleted_at: string | null }) {
  return {
    id: row.id,
    name: row.name,
    schemaVersion: row.schema_version,
    revision: row.revision,
    updatedAt: new Date(row.updated_at).toISOString(),
    deletedAt: row.deleted_at === null ? null : new Date(row.deleted_at).toISOString(),
  };
}

const organizationRowSchema = z.object({ id: z.string(), name: z.string(), slug: z.string() });
const membershipRowSchema = z.object({ role: orgRoleSchema, organizations: organizationRowSchema });

const UNIQUE_VIOLATION = '23505';
const LIMIT_REACHED = '53400';

class DatabaseError extends Error {
  constructor(operation: string, cause: { code?: string; message: string }) {
    super(`${operation}: ${cause.code ?? '?'} ${cause.message}`);
    this.name = 'DatabaseError';
  }
}

/**
 * Backend Supabase. Chaque requête de données part avec le jeton de l'utilisateur : Postgres
 * applique donc la RLS comme s'il interrogeait lui-même la base. L'API ne détient aucun droit
 * supérieur à celui de l'utilisateur qu'elle sert.
 */
export function supabaseBackend(config: SupabaseConfig): Backend {
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;
  const anonymous = createClient(config.url, config.publishableKey, options);

  return {
    worker: supabaseWorker(anonymous),

    async authenticate(token): Promise<AuthUser | null> {
      const { data, error } = await anonymous.auth.getClaims(token);
      if (error || !data) return null;
      const { sub, email, role } = data.claims;
      if (typeof sub !== 'string' || role !== 'authenticated') return null;
      return { id: sub, email: typeof email === 'string' ? email : null };
    },

    forUser(token, user): UserData {
      const client = createClient(config.url, config.publishableKey, {
        ...options,
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      return userData(client, user);
    },
  };
}

function userData(client: SupabaseClient, user: AuthUser): UserData {
  return {
    projects: supabaseProjects(client),
    assets: supabaseAssets(client),

    async listOrganizations(): Promise<Organization[]> {
      const { data, error } = await client
        .from('memberships')
        .select('role, organizations (id, name, slug)')
        .eq('user_id', user.id)
        .order('created_at');
      if (error) throw new DatabaseError('listOrganizations', error);
      return z
        .array(membershipRowSchema)
        .parse(data)
        .map((row) => ({ ...row.organizations, role: row.role }));
    },

    async createOrganization({ name, slug }): Promise<CreateOrganizationResult> {
      const { data, error } = await client.rpc('create_organization', { org_name: name, org_slug: slug });
      if (error?.code === UNIQUE_VIOLATION) return { ok: false, reason: 'slug_taken' };
      if (error?.code === LIMIT_REACHED) return { ok: false, reason: 'limit_reached' };
      if (error) throw new DatabaseError('createOrganization', error);
      return { ok: true, organization: { ...organizationRowSchema.parse(data), role: 'owner' } };
    },

    async listCreations(orgId): Promise<CreationSummary[]> {
      const { data, error } = await client.from('creations').select(SUMMARY_COLUMNS).eq('org_id', orgId).order('updated_at', { ascending: false });
      if (error) throw new DatabaseError('listCreations', error);
      return z.array(summaryRowSchema).parse(data);
    },

    async getCreation(orgId, id): Promise<Creation | null> {
      const { data, error } = await client.from('creations').select(CREATION_COLUMNS).eq('org_id', orgId).eq('id', id).maybeSingle();
      if (error) throw new DatabaseError('getCreation', error);
      return data === null ? null : creationRowSchema.parse(data);
    },

    async insertCreation(orgId, write: CreationWrite): Promise<Creation | 'exists'> {
      const { data, error } = await client
        .from('creations')
        .insert({
          org_id: orgId,
          id: write.id,
          name: write.name,
          schema_version: write.schemaVersion,
          document: write.document,
          deleted_at: write.deleted ? new Date().toISOString() : null,
        })
        .select(CREATION_COLUMNS)
        .single();
      if (error?.code === UNIQUE_VIOLATION) return 'exists';
      if (error) throw new DatabaseError('insertCreation', error);
      return creationRowSchema.parse(data);
    },

    async updateCreation(orgId, write, baseRevision): Promise<Creation | null> {
      // La condition sur `revision` fait le contrôle de concurrence dans la base elle-même :
      // si un autre appareil a écrit entre-temps, aucune ligne ne correspond.
      const { data, error } = await client
        .from('creations')
        .update({
          name: write.name,
          schema_version: write.schemaVersion,
          document: write.document,
          revision: baseRevision + 1,
          deleted_at: write.deleted ? new Date().toISOString() : null,
        })
        .eq('org_id', orgId)
        .eq('id', write.id)
        .eq('revision', baseRevision)
        .select(CREATION_COLUMNS)
        .maybeSingle();
      if (error) throw new DatabaseError('updateCreation', error);
      return data === null ? null : creationRowSchema.parse(data);
    },
  };
}
