import {
  approvalSchema,
  commentSchema,
  guestProjectSchema,
  guestSchema,
  projectDetailSchema,
  projectSummarySchema,
  versionSchema,
  versionSummarySchema,
  type Approval,
  type Guest,
  type ProjectComment,
  type Version,
  type VersionSummary,
} from '@spacefit/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { ProjectData, ProjectFailure, ProjectResult, ProjectWrite } from './ports';

/** Codes d'erreur levés par les fonctions de `infra/db` (voir la migration des projets). */
const FAILURES: Record<string, ProjectFailure> = {
  SF404: 'not_found',
  SF001: 'in_production',
  SF002: 'creation_missing',
  SF003: 'not_ready',
  SF004: 'superseded',
  SF005: 'stale',
  // Contrainte de table, clé étrangère, valeur hors domaine, texte qui n'est pas un uuid.
  '23514': 'invalid',
  '23503': 'invalid',
  '23502': 'invalid',
  '22P02': 'invalid',
  '22003': 'invalid',
};

interface DbError {
  code?: string;
  message: string;
}

function failure(operation: string, error: DbError): { ok: false; reason: ProjectFailure } {
  const reason = error.code === undefined ? undefined : FAILURES[error.code];
  if (!reason) throw new Error(`${operation}: ${error.code ?? '?'} ${error.message}`);
  return { ok: false, reason };
}

const ok = <T>(value: T): ProjectResult<T> => ({ ok: true, value });

/* Lignes rendues telles quelles par une fonction qui retourne une table (snake_case). */

const iso = (value: string): string => new Date(value).toISOString();

const versionRow = z
  .object({
    id: z.string(),
    variant_id: z.string(),
    number: z.number(),
    note: z.string(),
    sha256: z.string(),
    schema_version: z.number(),
    width_m: z.number(),
    depth_m: z.number(),
    height_m: z.number(),
    created_at: z.string(),
    document: z.record(z.string(), z.unknown()),
  })
  .transform(
    (row): Version =>
      versionSchema.parse({
        id: row.id,
        variantId: row.variant_id,
        number: row.number,
        note: row.note,
        sha256: row.sha256,
        schemaVersion: row.schema_version,
        dimensions: { width: row.width_m, depth: row.depth_m, height: row.height_m },
        createdAt: iso(row.created_at),
        document: row.document,
      }),
  );

const guestRow = z
  .object({ id: z.string(), email: z.string(), name: z.string(), expires_at: z.string(), revoked_at: z.string().nullable() })
  .transform(
    (row): Guest =>
      guestSchema.parse({ id: row.id, email: row.email, name: row.name, expiresAt: iso(row.expires_at), revokedAt: row.revoked_at === null ? null : iso(row.revoked_at) }),
  );

const commentRow = z
  .object({ id: z.string(), version_id: z.string().nullable(), author: z.string(), author_name: z.string(), body: z.string(), created_at: z.string() })
  .transform(
    (row): ProjectComment =>
      commentSchema.parse({ id: row.id, versionId: row.version_id, author: row.author, authorName: row.author_name, body: row.body, createdAt: iso(row.created_at) }),
  );

function columns(write: ProjectWrite): Record<string, string | number | null> {
  return {
    ...(write.title === undefined ? {} : { title: write.title }),
    ...(write.clientName === undefined ? {} : { client_name: write.clientName }),
    ...(write.space === undefined ? {} : { space_width_m: write.space.width, space_depth_m: write.space.depth, space_height_m: write.space.height }),
    ...(write.door === undefined ? {} : { door_width_m: write.door.width, door_height_m: write.door.height }),
  };
}

const VERSION_COLUMNS = 'id, variant_id, number, note, sha256, schema_version, width_m, depth_m, height_m, created_at, document';

export function supabaseProjects(client: SupabaseClient): ProjectData {
  return {
    async list(orgId) {
      const { data, error } = await client.rpc('project_list', { target_org: orgId });
      if (error) throw new Error(`project_list: ${error.code} ${error.message}`);
      return z.array(projectSummarySchema).parse(data);
    },

    async get(orgId, projectId) {
      const { data, error } = await client.rpc('project_detail', { target_org: orgId, target_project: projectId });
      if (error) throw new Error(`project_detail: ${error.code} ${error.message}`);
      return data === null ? null : projectDetailSchema.parse(data);
    },

    async create(orgId, input) {
      const { data, error } = await client.from('projects').insert({ org_id: orgId, ...columns(input) }).select('id').single();
      if (error?.code === 'SF010') return 'limit_reached';
      if (error) throw new Error(`createProject: ${error.code} ${error.message}`);
      return z.object({ id: z.string() }).parse(data).id;
    },

    async update(orgId, projectId, patch) {
      const { data, error } = await client.from('projects').update(columns(patch)).eq('org_id', orgId).eq('id', projectId).select('id').maybeSingle();
      if (error) return failure('updateProject', error);
      return data === null ? { ok: false, reason: 'not_found' } : ok(null);
    },

    async addVariant(orgId, projectId, { label, creationId }) {
      const { error } = await client.from('variants').insert({ org_id: orgId, project_id: projectId, label, creation_id: creationId });
      // Clé étrangère : la création (ou le projet) n'existe pas dans cette organisation.
      if (error?.code === '23503') return { ok: false, reason: 'creation_missing' };
      return error ? failure('addVariant', error) : ok(null);
    },

    async shareVersion(variantId, expectedRevision, note, dimensions): Promise<ProjectResult<VersionSummary>> {
      const { data, error } = await client.rpc('share_version', {
        target_variant: variantId,
        expected_revision: expectedRevision,
        version_note: note,
        width: dimensions.width,
        depth: dimensions.depth,
        height: dimensions.height,
      });
      if (error) return failure('share_version', error);
      return ok(versionSummarySchema.parse(versionRow.parse(data)));
    },

    async getVersion(orgId, projectId, versionId) {
      const { data, error } = await client.from('document_versions').select(VERSION_COLUMNS).eq('org_id', orgId).eq('project_id', projectId).eq('id', versionId).maybeSingle();
      if (error) throw new Error(`getVersion: ${error.code} ${error.message}`);
      return data === null ? null : versionRow.parse(data);
    },

    async inviteGuest(projectId, email, name) {
      const { data, error } = await client.rpc('invite_guest', { target_project: projectId, guest_email: email, guest_name: name });
      return error ? failure('invite_guest', error) : ok(guestRow.parse(data));
    },

    async revokeGuest(guestId) {
      const { error } = await client.rpc('revoke_guest', { target_guest: guestId });
      return error ? failure('revoke_guest', error) : ok(null);
    },

    async addComment(projectId, versionId, body) {
      const { data, error } = await client.rpc('add_comment', { target_project: projectId, target_version: versionId, comment_body: body });
      return error ? failure('add_comment', error) : ok(commentRow.parse(data));
    },

    async confirmSurvey(projectId, space, door) {
      const { error } = await client.rpc('confirm_survey', {
        target_project: projectId,
        space_width: space.width,
        space_depth: space.depth,
        space_height: space.height,
        door_width: door.width,
        door_height: door.height,
      });
      return error ? failure('confirm_survey', error) : ok(null);
    },

    async startProduction(projectId) {
      const { error } = await client.rpc('start_production', { target_project: projectId });
      return error ? failure('start_production', error) : ok(null);
    },

    async guestProject(projectId) {
      const { data, error } = await client.rpc('guest_project', { target_project: projectId });
      if (error) {
        // Un identifiant qui n'est pas un uuid ne désigne aucun projet.
        if (error.code === '22P02') return null;
        throw new Error(`guest_project: ${error.code} ${error.message}`);
      }
      return data === null ? null : guestProjectSchema.parse(data);
    },

    async guestGuide(projectId, mark) {
      const { data, error } = await client.rpc('guest_guide', { target_project: projectId, mark });
      if (error) {
        if (error.code === '22P02') return null;
        throw new Error(`guest_guide: ${error.code} ${error.message}`);
      }
      return typeof data === 'boolean' ? data : null;
    },

    async guestComment(projectId, versionId, body) {
      const { data, error } = await client.rpc('guest_add_comment', { target_project: projectId, target_version: versionId, comment_body: body });
      return error ? failure('guest_add_comment', error) : ok(commentSchema.parse(data));
    },

    async guestDecide(projectId, versionId, decision, comment): Promise<ProjectResult<Approval>> {
      const { data, error } = await client.rpc('guest_decide', { target_project: projectId, target_version: versionId, guest_decision: decision, guest_comment: comment });
      return error ? failure('guest_decide', error) : ok(approvalSchema.parse(data));
    },
  };
}
