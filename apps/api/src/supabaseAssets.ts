import { assetSchema, derivativeKindSchema } from '@spacefit/contracts';
import { supabaseRenderReport } from './supabaseRenders';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { AssetData, AssetFailure, AssetResult, AssetStep, JobReportOutcome, LaunchedJob, StoredAsset, WorkerData } from './ports';

/** Codes d'erreur levés par les fonctions de `infra/db` (voir la migration des fichiers importés). */
const FAILURES: Record<string, AssetFailure> = {
  SF404: 'not_found',
  SF003: 'not_ready',
  SF010: 'limit_reached',
  SF011: 'quota_reached',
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

function failure(operation: string, error: DbError): { ok: false; reason: AssetFailure } {
  const reason = error.code === undefined ? undefined : FAILURES[error.code];
  if (!reason) throw new Error(`${operation}: ${error.code ?? '?'} ${error.message}`);
  return { ok: false, reason };
}

const iso = (value: string): string => new Date(value).toISOString();

/** Ligne rendue par `private.asset_json` : le fichier, plus ses clés de stockage. */
/** Exporté pour la vitrine publique, qui sert les modèles d'un meuble publié. */
export const storedAssetRow = z
  .object({
    originalKey: z.string(),
    derivatives: z.array(z.object({ kind: derivativeKindSchema, key: z.string() }).loose()),
    deadlineAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .loose()
  .transform((row): StoredAsset => {
    const { originalKey, ...rest } = row;
    return {
      originalKey,
      keys: Object.fromEntries(row.derivatives.map((derivative) => [derivative.kind, derivative.key])),
      asset: assetSchema.parse({
        ...rest,
        deadlineAt: row.deadlineAt === null ? null : iso(row.deadlineAt),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      }),
    };
  });

const jobRow = z
  .object({ id: z.string(), kind: z.enum(['cad_analysis', 'cad_conversion']), secret: z.string(), deadlineAt: z.string() })
  .transform((row): LaunchedJob => ({ ...row, deadlineAt: iso(row.deadlineAt) }));

const stepRow = z.object({ asset: storedAssetRow, job: jobRow.nullable() }).transform((row): AssetStep => ({ stored: row.asset, job: row.job }));

const ok = <T>(value: T): AssetResult<T> => ({ ok: true, value });

export function supabaseAssets(client: SupabaseClient): AssetData {
  return {
    async list(orgId) {
      const [assets, usage] = await Promise.all([client.rpc('asset_list', { target_org: orgId }), client.rpc('asset_usage', { target_org: orgId })]);
      if (assets.error) throw new Error(`asset_list: ${assets.error.message}`);
      if (usage.error) throw new Error(`asset_usage: ${usage.error.message}`);
      return {
        assets: z.array(storedAssetRow).parse(assets.data),
        usage: z.object({ used: z.number(), limit: z.number() }).parse(usage.data ?? { used: 0, limit: 0 }),
      };
    },

    async get(orgId, assetId) {
      const { data, error } = await client.rpc('asset_detail', { target_org: orgId, target_asset: assetId });
      if (error) throw new Error(`asset_detail: ${error.message}`);
      return data === null ? null : storedAssetRow.parse(data);
    },

    async create(orgId, input) {
      const { data, error } = await client.rpc('create_asset', { target_org: orgId, file_name: input.name, file_format: input.format, file_size: input.sizeBytes });
      return error ? failure('create_asset', error) : ok(storedAssetRow.parse(data));
    },

    async uploaded(assetId, idempotencyKey) {
      const { data, error } = await client.rpc('asset_uploaded', { target_asset: assetId, idem: idempotencyKey });
      return error ? failure('asset_uploaded', error) : ok(stepRow.parse(data));
    },

    async confirm(assetId, confirmation, idempotencyKey) {
      const { data, error } = await client.rpc('confirm_asset', {
        target_asset: assetId,
        scale: confirmation.unitScale,
        front_side: confirmation.front,
        kind: confirmation.furnitureKind,
        width: confirmation.dimensions.width,
        depth: confirmation.dimensions.depth,
        height: confirmation.dimensions.height,
        idem: idempotencyKey,
      });
      return error ? failure('confirm_asset', error) : ok(stepRow.parse(data));
    },

    async guestAsset(projectId, assetId) {
      const { data, error } = await client.rpc('guest_asset', { target_project: projectId, target_asset: assetId });
      if (error) throw new Error(`guest_asset: ${error.message}`);
      return data === null ? null : storedAssetRow.parse(data);
    },
  };
}

/** Résultat d'un job, sans session : la base vérifie le secret du job. */
export function supabaseWorker(anonymous: SupabaseClient): WorkerData {
  return {
    reportRender: supabaseRenderReport(anonymous),
    async reportJob(jobId, secret, succeeded, result): Promise<JobReportOutcome> {
      const { data, error } = await anonymous.rpc('job_report', { target_job: jobId, secret, succeeded, result });
      if (error?.code === 'SF404' || error?.code === '22P02') return 'not_found';
      if (error) throw new Error(`job_report: ${error.code ?? '?'} ${error.message}`);
      return z.enum(['recorded', 'duplicate', 'expired']).parse(data);
    },
  };
}
