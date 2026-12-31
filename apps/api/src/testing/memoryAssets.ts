import type { Asset, AssetDerivative, DerivativeKind } from '@spacefit/contracts';
import { derivativeKey, originalKey } from '../files';
import type { AssetData, AssetFailure, AssetResult, AssetStep, AuthUser, JobReportOutcome, LaunchedJob, StoredAsset, WorkerData } from '../ports';
import type { MemoryProject } from './memoryProjects';

interface MemoryJob {
  id: string;
  orgId: string;
  assetId: string;
  kind: 'cad_analysis' | 'cad_conversion';
  status: 'queued' | 'succeeded' | 'failed' | 'expired';
  idempotencyKey: string;
  secret: string;
  deadline: number;
  /** Quota : `null` pour une analyse, qui n'en consomme pas. */
  usage: 'reserved' | 'confirmed' | 'released' | null;
}

export interface MemoryAsset {
  orgId: string;
  asset: Asset;
}

export interface AssetHost {
  assets: Map<string, MemoryAsset>;
  jobs: Map<string, MemoryJob>;
  projects: Map<string, MemoryProject>;
  memberOrg(orgId: string): unknown;
  now(): string;
  /** Heure de la base, sans la faire avancer. */
  time(): number;
  quota: number;
}

const no = (reason: AssetFailure): { ok: false; reason: AssetFailure } => ({ ok: false, reason });
const yes = <T>(value: T): AssetResult<T> => ({ ok: true, value });

export function stored(entry: MemoryAsset): StoredAsset {
  const keys: Partial<Record<DerivativeKind, string>> = {};
  for (const derivative of entry.asset.derivatives) keys[derivative.kind] = derivativeKey(entry.orgId, entry.asset.id, derivative.kind);
  return { asset: structuredClone(entry.asset), originalKey: originalKey(entry.orgId, entry.asset.id, entry.asset.format), keys };
}

/** Clôt les jobs dont l'échéance est passée, comme `private.expire_jobs`. */
function expire(host: AssetHost): void {
  for (const job of host.jobs.values()) {
    if (job.status !== 'queued' || job.deadline >= host.time()) continue;
    job.status = 'expired';
    if (job.usage === 'reserved') job.usage = 'released';
    const entry = host.assets.get(job.assetId);
    if (entry && (entry.asset.status === 'analysing' || entry.asset.status === 'converting')) {
      Object.assign(entry.asset, { status: 'failed', rejection: 'timeout', deadlineAt: null });
    }
  }
}

function used(host: AssetHost, orgId: string): number {
  return [...host.jobs.values()].filter((job) => job.orgId === orgId && (job.usage === 'reserved' || job.usage === 'confirmed')).length;
}

/**
 * Fichiers importés en mémoire pour les tests de l'API. Reprend les règles de la migration :
 * appartenance, enchaînement, idempotence, échéance, quota réservé puis confirmé ou rendu.
 * La référence reste la base (tests pgTAP et tests d'intégration).
 */
export function memoryAssets(host: AssetHost, user: AuthUser): AssetData {
  const owned = (assetId: string): MemoryAsset | null => {
    const entry = host.assets.get(assetId);
    return entry && host.memberOrg(entry.orgId) ? entry : null;
  };
  const newJob = (entry: MemoryAsset, kind: MemoryJob['kind'], idempotencyKey: string, minutes: number): LaunchedJob => {
    const job: MemoryJob = {
      id: crypto.randomUUID(),
      orgId: entry.orgId,
      assetId: entry.asset.id,
      kind,
      status: 'queued',
      idempotencyKey,
      secret: `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, ''),
      deadline: host.time() + minutes * 60_000,
      usage: kind === 'cad_conversion' ? 'reserved' : null,
    };
    host.jobs.set(job.id, job);
    entry.asset.deadlineAt = new Date(job.deadline).toISOString();
    return { id: job.id, kind, secret: job.secret, deadlineAt: entry.asset.deadlineAt };
  };
  const replayed = (entry: MemoryAsset, key: string): boolean => [...host.jobs.values()].some((job) => job.orgId === entry.orgId && job.idempotencyKey === key);
  const step = (entry: MemoryAsset, job: LaunchedJob | null): AssetResult<AssetStep> => yes({ stored: stored(entry), job });

  return {
    list: async (orgId) => {
      if (!host.memberOrg(orgId)) return { assets: [], usage: { used: 0, limit: 0 } };
      expire(host);
      return {
        assets: [...host.assets.values()].filter((entry) => entry.orgId === orgId).map(stored).reverse(),
        usage: { used: used(host, orgId), limit: host.quota },
      };
    },

    get: async (orgId, assetId) => {
      if (!host.memberOrg(orgId)) return null;
      expire(host);
      const entry = host.assets.get(assetId);
      return entry && entry.orgId === orgId ? stored(entry) : null;
    },

    create: async (orgId, input) => {
      if (!host.memberOrg(orgId)) return no('not_found');
      const stamp = host.now();
      const entry: MemoryAsset = {
        orgId,
        asset: {
          id: crypto.randomUUID(),
          name: input.name,
          format: input.format,
          sizeBytes: input.sizeBytes,
          status: 'uploading',
          sha256: null,
          analysis: null,
          unitScale: null,
          front: null,
          furnitureKind: '',
          dimensions: null,
          editability: null,
          report: null,
          rejection: null,
          derivatives: [],
          deadlineAt: null,
          createdAt: stamp,
          updatedAt: stamp,
        },
      };
      host.assets.set(entry.asset.id, entry);
      return yes(stored(entry));
    },

    uploaded: async (assetId, idempotencyKey) => {
      const entry = owned(assetId);
      if (!entry) return no('not_found');
      if (replayed(entry, idempotencyKey)) return step(entry, null);
      const { asset } = entry;
      if (asset.status !== 'uploading' && !(asset.status === 'failed' && asset.analysis === null)) return no('not_ready');
      const job = newJob(entry, 'cad_analysis', idempotencyKey, 10);
      Object.assign(asset, { status: 'analysing', rejection: null, updatedAt: host.now() });
      return step(entry, job);
    },

    confirm: async (assetId, confirmation, idempotencyKey) => {
      const entry = owned(assetId);
      if (!entry) return no('not_found');
      if (replayed(entry, idempotencyKey)) return step(entry, null);
      const { asset } = entry;
      if (asset.analysis === null || !['needs_confirmation', 'rejected', 'failed'].includes(asset.status)) return no('not_ready');
      expire(host);
      if (used(host, entry.orgId) >= host.quota) return no('quota_reached');
      const job = newJob(entry, 'cad_conversion', idempotencyKey, 20);
      Object.assign(asset, {
        status: 'converting',
        unitScale: confirmation.unitScale,
        front: confirmation.front,
        furnitureKind: confirmation.furnitureKind,
        dimensions: confirmation.dimensions,
        report: null,
        rejection: null,
        editability: null,
        derivatives: asset.derivatives.filter((derivative) => derivative.kind === 'preview'),
        updatedAt: host.now(),
      });
      return step(entry, job);
    },

    guestAsset: async (projectId, assetId) => {
      const project = host.projects.get(projectId);
      const entry = host.assets.get(assetId);
      const email = user.email?.toLowerCase();
      const guest = project?.detail.guests.find((candidate) => candidate.email === email);
      if (!project || !entry || !guest || guest.revokedAt !== null || Date.parse(guest.expiresAt) <= host.time()) return null;
      if (entry.orgId !== project.orgId || entry.asset.status !== 'ready') return null;
      const referenced = [...project.documents.values()].some((version) =>
        Object.values((version.document.nodes ?? {}) as Record<string, { kind?: string; assetId?: string }>).some(
          (node) => node.kind === 'asset' && node.assetId === assetId,
        ),
      );
      return referenced ? stored(entry) : null;
    },
  };
}

export function memoryWorker(host: AssetHost): Pick<WorkerData, 'reportJob'> {
  return {
    reportJob: async (jobId, secret, succeeded, result): Promise<JobReportOutcome> => {
      const job = host.jobs.get(jobId);
      if (!job || job.secret !== secret) return 'not_found';
      if (job.status !== 'queued') return 'duplicate';
      if (job.deadline < host.time()) {
        expire(host);
        return 'expired';
      }
      const entry = host.assets.get(job.assetId);
      if (!entry) return 'not_found';
      const { asset } = entry;
      job.status = succeeded ? 'succeeded' : 'failed';
      const reason = typeof result.reason === 'string' ? result.reason : 'failed';
      const refusal = { status: reason === 'failed' ? 'failed' : 'rejected', rejection: reason, report: result.report ?? null, deadlineAt: null };
      const derivative = (kind: DerivativeKind, value: Record<string, unknown>): AssetDerivative => ({
        kind,
        sizeBytes: Number(value.sizeBytes),
        triangles: Number(value.triangles),
        maxDeviationM: typeof value.maxDeviationM === 'number' ? value.maxDeviationM : null,
        sha256: String(value.sha256),
      });

      if (job.kind === 'cad_analysis') {
        if (!succeeded) Object.assign(asset, refusal);
        else {
          Object.assign(asset, { status: 'needs_confirmation', sha256: result.sha256, analysis: result.analysis, deadlineAt: null });
          if (result.preview) asset.derivatives = [derivative('preview', result.preview as Record<string, unknown>)];
        }
      } else if (succeeded) {
        const outputs = result.outputs as Array<Record<string, unknown> & { kind: DerivativeKind }>;
        asset.derivatives = [...asset.derivatives.filter((existing) => existing.kind === 'preview'), ...outputs.map((output) => derivative(output.kind, output))];
        Object.assign(asset, { status: 'ready', report: result.report, rejection: null, editability: result.editability, dimensions: result.dimensions, deadlineAt: null });
        job.usage = 'confirmed';
      } else {
        Object.assign(asset, refusal);
        job.usage = 'released';
      }
      asset.updatedAt = host.now();
      return 'recorded';
    },
  };
}
