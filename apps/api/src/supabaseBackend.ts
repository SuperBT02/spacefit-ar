import { assistantUsageSchema, creationSchema, creationSummarySchema, guideStateSchema, organizationSchema, type Creation, type CreationSummary, type Organization } from '@spacefit/contracts';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { AuthUser, Backend, CreationWrite, UserData } from './ports';
import { supabaseAdmin } from './supabaseAdmin';
import { supabaseAssets, supabaseWorker } from './supabaseAssets';
import { supabaseRenders } from './supabaseRenders';
import { supabaseProjects } from './supabaseProjects';
import { supabaseBranding, supabasePublic, supabaseShowcase } from './supabaseShowcase';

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

const UNIQUE_VIOLATION = '23505';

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
    public: supabasePublic(anonymous),

    async authenticate(token): Promise<AuthUser | null> {
      const { data, error } = await anonymous.auth.getClaims(token);
      if (error || !data) return null;
      const { sub, email, role } = data.claims;
      if (typeof sub !== 'string' || role !== 'authenticated') return null;
      return { id: sub, email: typeof email === 'string' ? email : null };
    },

    forUser(token): UserData {
      const client = createClient(config.url, config.publishableKey, {
        ...options,
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      return userData(client);
    },
  };
}

function userData(client: SupabaseClient): UserData {
  return {
    projects: supabaseProjects(client),
    assets: supabaseAssets(client),
    admin: supabaseAdmin(client),
    guide: {
      async get(orgId) {
        const { data, error } = await client.rpc('my_guide', { target_org: orgId });
        if (error) throw new DatabaseError('my_guide', error);
        return data === null ? null : guideStateSchema.parse(data);
      },
      async update(orgId, request) {
        const { data, error } = await client.rpc('update_guide', {
          target_org: orgId,
          what: request.action,
          page: request.action === 'seen' ? request.page : null,
        });
        if (error?.code === 'SF404') return null;
        if (error) throw new DatabaseError('update_guide', error);
        return guideStateSchema.parse(data);
      },
    },
    assistant: {
      async usage(orgId) {
        const { data, error } = await client.rpc('assistant_usage', { target_org: orgId });
        if (error) throw new DatabaseError('assistant_usage', error);
        return data === null ? null : assistantUsageSchema.parse(data);
      },
      async reserve(orgId, idempotencyKey, followUp) {
        const { data, error } = await client.rpc('reserve_assistant', { target_org: orgId, idem: idempotencyKey, follow_up: followUp ?? null });
        if (error?.code === 'SF015') return { ok: false, reason: 'quota_reached' };
        if (error?.code === 'SF016') return { ok: false, reason: 'paused' };
        if (error?.code === 'SF404') return { ok: false, reason: 'forbidden' };
        if (error) throw new DatabaseError('reserve_assistant', error);
        const reserved = data as { task: string | null; secret?: string };
        if (reserved.task === null || reserved.secret === undefined) return { ok: false, reason: 'duplicate' };
        return { ok: true, task: reserved.task, secret: reserved.secret };
      },
      async settle(task, secret, result) {
        const { error } = await client.rpc('settle_assistant', {
          target_task: task,
          secret,
          succeeded: result.succeeded,
          task_outcome: result.outcome,
          used_model: result.model,
          tokens_in: result.inputTokens,
          tokens_out: result.outputTokens,
          cost: result.costUsd,
        });
        if (error) throw new DatabaseError('settle_assistant', error);
      },
    },
    renders: supabaseRenders(client),
    showcase: supabaseShowcase(client),
    branding: supabaseBranding(client),

    async listOrganizations(): Promise<Organization[]> {
      // La fonction rattache d'abord les invitations qui attendaient cette adresse confirmée.
      const { data, error } = await client.rpc('my_organizations');
      if (error) throw new DatabaseError('listOrganizations', error);
      return z.array(organizationSchema).parse(data);
    },

    async recordActivity(orgId, kind): Promise<void> {
      const { error } = await client.rpc('record_activity', { target_org: orgId, what: kind, amount: 1 });
      if (error) throw new DatabaseError('recordActivity', error);
    },

    async contentAccessLog(orgId) {
      const { data, error } = await client.rpc('content_access_log', { target_org: orgId });
      if (error) throw new DatabaseError('contentAccessLog', error);
      if (data === null) return null;
      return z
        .array(z.object({ at: z.string(), detail: z.string(), reason: z.string() }))
        .parse(data)
        .map((line) => ({ ...line, at: new Date(line.at).toISOString() }));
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
