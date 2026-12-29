import {
  analysisReportSchema,
  assetFileKindSchema,
  confirmAssetRequestSchema,
  conversionReportSchema,
  CONVERSION_TOLERANCE_M,
  createAssetRequestSchema,
  dimensionsSchema,
  formatFromFileName,
  MAX_ASSET_BYTES,
  type AssetFileResponse,
  type CreateAssetResponse,
  type JobPayload,
  type ListAssetsResponse,
  orgSlugSchema,
} from '@spacefit/contracts';
import { scaledSize, scaleFromKnownDimension, sourceAxis, UNIT_TO_METERS } from '@spacefit/core/import';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { derivativeKey, type FileStore } from './files';
import { fail, readJson, type Env } from './http';
import type { JobLauncher } from './jobs';
import { mockLauncher } from './mockConverter';
import type { AssetFailure, AssetStep, Backend, JobReportOutcome, StoredAsset } from './ports';

export interface AssetOptions {
  files: FileStore;
  /** `'mock'` : convertisseur simulé. `null` : aucun convertisseur, l'import est fermé. */
  launcher: JobLauncher | 'mock' | null;
  /** Plafond par fichier de cet environnement, s'il est plus bas que `MAX_ASSET_BYTES` (stockage limité). */
  maxAssetBytes?: number;
}

const uuid = z.uuid();

/** Durées de vie des liens signés, en secondes. */
const UPLOAD_TTL = 3600;
const DOWNLOAD_TTL = 600;
const WORKER_TTL = 1800;

const FAILURES: Record<AssetFailure, [404 | 409 | 403 | 400, Parameters<typeof fail>[2], string]> = {
  not_found: [404, 'not_found', 'Fichier introuvable.'],
  not_ready: [409, 'not_ready', 'Ce fichier n’en est pas à cette étape.'],
  limit_reached: [403, 'limit_reached', 'Nombre maximal de fichiers atteint pour cet atelier.'],
  quota_reached: [403, 'quota_reached', 'Le nombre de conversions du mois est atteint.'],
  invalid: [400, 'invalid_request', 'Requête invalide.'],
};

function refuse(c: Context, reason: AssetFailure): Response {
  const [status, code, message] = FAILURES[reason];
  return fail(c, status, code, message);
}

/** Ce que le rappel d'un job porte dans son lien signé : de quoi retrouver les sorties sans session. */
const callbackGrant = z.object({ j: z.uuid(), o: z.uuid(), a: z.uuid(), t: z.enum(['cad_analysis', 'cad_conversion']) });
type CallbackGrant = z.infer<typeof callbackGrant>;

const round = (value: number): number => Math.round(value * 10000) / 10000;

/**
 * Routes des fichiers importés (EF-20 à EF-24).
 *
 *   atelier  `/v1/assets…`            session et organisation vérifiées, comme le reste de l'API
 *   client   `/v1/guest/…/assets…`    la base vérifie l'invitation ET que le fichier est dans une version partagée
 *   fichiers `/files/:token`          aucun compte : le lien signé vaut pour une clé, une opération, quelques minutes
 *   jobs     `/jobs/:token/report`    aucun compte : lien signé du job + secret du job, vérifié par la base
 */
export function registerAssetRoutes(app: Hono<Env>, backend: Backend, options: AssetOptions | undefined): void {
  const closed = (c: Context): Response => fail(c, 503, 'converter_unavailable', 'L’import de fichiers n’est pas disponible pour le moment.');

  if (!options) {
    app.all('/v1/assets', closed);
    app.all('/v1/assets/*', closed);
    return;
  }
  const { files } = options;
  const maxBytes = Math.min(options.maxAssetBytes ?? MAX_ASSET_BYTES, MAX_ASSET_BYTES);
  const launcher: JobLauncher | null =
    options.launcher === 'mock' ? mockLauncher(files, (url, secret, report) => reportByUrl(url, secret, report)) : options.launcher;

  /* ── Résultat d'un job ─────────────────────────────────────────────────────────────── */

  async function complete(grant: CallbackGrant, secret: string, body: unknown): Promise<JobReportOutcome | 'invalid'> {
    const giveUp = async (): Promise<'invalid'> => {
      await backend.worker.reportJob(grant.j, secret, false, { reason: 'failed' });
      return 'invalid';
    };

    if (grant.t === 'cad_analysis') {
      const report = analysisReportSchema.safeParse(body);
      if (!report.success) return giveUp();
      if (!report.data.ok) return backend.worker.reportJob(grant.j, secret, false, { reason: report.data.reason });
      // La taille de l'aperçu est celle du stockage, pas celle qu'annonce le convertisseur.
      const stored = report.data.preview ? await files.head(derivativeKey(grant.o, grant.a, 'preview')) : null;
      const preview = report.data.preview && stored ? { ...report.data.preview, sizeBytes: stored.size } : null;
      return backend.worker.reportJob(grant.j, secret, true, { sha256: report.data.sha256, analysis: report.data.analysis, preview });
    }

    const report = conversionReportSchema.safeParse(body);
    if (!report.success) return giveUp();
    if (!report.data.ok) {
      return backend.worker.reportJob(grant.j, secret, false, { reason: report.data.reason, report: report.data.report ?? null });
    }
    const { outputs, report: fidelity } = report.data;
    // La tolérance est appliquée ICI, quoi qu'en dise le convertisseur (EF-22).
    const worst = Math.max(fidelity.maxDeviationM, ...outputs.map((output) => output.maxDeviationM));
    if (worst > CONVERSION_TOLERANCE_M) {
      return backend.worker.reportJob(grant.j, secret, false, { reason: 'out_of_tolerance', report: { ...fidelity, maxDeviationM: worst, toleranceM: CONVERSION_TOLERANCE_M } });
    }
    const dimensions = dimensionsSchema.safeParse({
      width: round(report.data.dimensions.width),
      depth: round(report.data.dimensions.depth),
      height: round(report.data.dimensions.height),
    });
    const checked: Array<(typeof outputs)[number]> = [];
    for (const output of outputs) {
      const stored = await files.head(derivativeKey(grant.o, grant.a, output.kind));
      if (stored) checked.push({ ...output, sizeBytes: stored.size });
    }
    // Sans modèle web réellement écrit, il n'y a rien à montrer.
    if (!dimensions.success || !checked.some((output) => output.kind === 'web')) return giveUp();
    return backend.worker.reportJob(grant.j, secret, true, {
      editability: report.data.editability,
      dimensions: dimensions.data,
      report: { ...fidelity, toleranceM: CONVERSION_TOLERANCE_M },
      outputs: checked,
    });
  }

  async function reportByToken(token: string, secret: string, body: unknown): Promise<JobReportOutcome | 'invalid'> {
    const grant = callbackGrant.safeParse(await files.verify(token));
    return grant.success ? complete(grant.data, secret, body) : 'not_found';
  }

  function reportByUrl(url: string, secret: string, body: unknown): Promise<JobReportOutcome | 'invalid'> {
    const token = /\/jobs\/([^/]+)\/report$/.exec(new URL(url).pathname)?.[1] ?? '';
    return reportByToken(token, secret, body);
  }

  app.post('/jobs/:token/report', async (c) => {
    const secret = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    if (!secret) return fail(c, 401, 'unauthenticated', 'Secret du job manquant.');
    const outcome = await reportByToken(c.req.param('token'), secret, await readJson(c));
    if (outcome === 'not_found') return fail(c, 404, 'not_found', 'Job introuvable.');
    if (outcome === 'invalid') return fail(c, 400, 'invalid_request', 'Résultat illisible : le job est clos en échec.');
    return c.json({ outcome });
  });

  app.on(['GET', 'PUT'], '/files/:token', (c) => files.serve(c.req.raw, c.req.param('token')));

  /* ── Lancement ─────────────────────────────────────────────────────────────────────── */

  /** Remet le job au convertisseur. S'il est injoignable, le job est clos et le quota rendu. */
  async function launch(orgId: string, step: AssetStep): Promise<boolean> {
    const { stored, job } = step;
    if (!job) return true;
    const { asset } = stored;
    const abandon = async (): Promise<false> => {
      await backend.worker.reportJob(job.id, job.secret, false, { reason: 'failed' });
      return false;
    };
    if (!launcher) return abandon();

    const callback = await files.sign({ j: job.id, o: orgId, a: asset.id, t: job.kind }, WORKER_TTL);
    const common = {
      jobId: job.id,
      callbackUrl: `${files.publicUrl}/jobs/${callback.token}/report`,
      callbackSecret: job.secret,
      deadlineAt: job.deadlineAt,
      input: { url: (await files.downloadUrl(stored.originalKey, WORKER_TTL)).url, format: asset.format, name: asset.name, sizeBytes: asset.sizeBytes },
    };
    const target = async (kind: 'preview' | 'web' | 'mobile' | 'usdz'): Promise<[string, string]> => {
      const key = derivativeKey(orgId, asset.id, kind);
      return [key, (await files.uploadTarget(key, { maxBytes, ttlSeconds: WORKER_TTL, immutable: false })).url];
    };

    let payload: JobPayload;
    const keys: Record<string, string> = {};
    if (job.kind === 'cad_analysis') {
      const [key, url] = await target('preview');
      keys.preview = key;
      payload = { ...common, kind: 'cad_analysis', outputs: { preview: url } };
    } else {
      if (asset.unitScale === null || asset.front === null) return abandon();
      const [web, mobile, usdz] = await Promise.all([target('web'), target('mobile'), target('usdz')]);
      Object.assign(keys, { web: web[0], mobile: mobile[0], usdz: usdz[0] });
      payload = {
        ...common,
        kind: 'cad_conversion',
        params: { unitScale: asset.unitScale, front: asset.front, toleranceM: CONVERSION_TOLERANCE_M },
        outputs: { web: web[1], mobile: mobile[1], usdz: usdz[1] },
      };
    }
    return (await launcher.launch({ payload, keys })) ? true : abandon();
  }

  /* ── Atelier ───────────────────────────────────────────────────────────────────────── */

  async function load(c: Context<Env>): Promise<StoredAsset | null> {
    const id = uuid.safeParse(c.req.param('assetId'));
    return id.success ? c.get('data').assets.get(c.get('org').id, id.data) : null;
  }
  const missing = (c: Context): Response => refuse(c, 'not_found');

  /** Relit le fichier après une étape et répond avec son état courant. */
  async function answer(c: Context<Env>, assetId: string, launched: boolean, status: 200 | 201 = 200): Promise<Response> {
    if (!launched) return fail(c, 503, 'converter_unavailable', 'Le convertisseur est injoignable. Réessayez dans un instant.');
    const current = await c.get('data').assets.get(c.get('org').id, assetId);
    return current ? c.json(current.asset, status) : missing(c);
  }

  app.get('/v1/assets', async (c) => {
    const { assets, usage } = await c.get('data').assets.list(c.get('org').id);
    return c.json({ assets: assets.map((stored) => stored.asset), usage } satisfies ListAssetsResponse);
  });

  /** Déclare un fichier et rend le lien signé où l'envoyer. Rien n'est lu ici : ni contenu, ni cote. */
  app.post('/v1/assets', async (c) => {
    const body = createAssetRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom ou taille du fichier invalide.');
    const format = formatFromFileName(body.data.name);
    if (!format.ok) {
      const refusal: Record<typeof format.reason, string> = {
        dwg: 'Le DWG n’est pas lu. Exportez votre plan en STEP (3D) ou en DXF depuis votre logiciel.',
        fbx: 'Le FBX n’est pas encore lu. Exportez votre meuble en STEP ou en GLB depuis votre logiciel.',
        unsupported: 'Format non pris en charge. Formats acceptés : STEP, GLB, OBJ et STL.',
      };
      return fail(c, 415, 'unsupported_format', refusal[format.reason]);
    }
    if (body.data.sizeBytes > maxBytes) return fail(c, 413, 'file_too_large', `Ce fichier dépasse ${Math.floor(maxBytes / (1024 * 1024))} Mo.`);
    if (!launcher) return closed(c);
    const created = await c.get('data').assets.create(c.get('org').id, { name: body.data.name, format: format.format, sizeBytes: body.data.sizeBytes });
    if (!created.ok) return refuse(c, created.reason);
    const upload = await files.uploadTarget(created.value.originalKey, { maxBytes: body.data.sizeBytes, ttlSeconds: UPLOAD_TTL, immutable: true });
    return c.json({ asset: created.value.asset, upload } satisfies CreateAssetResponse, 201);
  });

  app.get('/v1/assets/:assetId', async (c) => {
    const stored = await load(c);
    return stored ? c.json(stored.asset) : missing(c);
  });

  /** L'envoi est terminé : vérifie que l'original est bien arrivé, puis lance l'analyse. */
  app.post('/v1/assets/:assetId/uploaded', async (c) => {
    const stored = await load(c);
    if (!stored) return missing(c);
    const original = await files.head(stored.originalKey);
    if (!original || original.size !== stored.asset.sizeBytes) {
      return fail(c, 409, 'upload_missing', 'Le fichier n’est pas arrivé en entier. Renvoyez-le.');
    }
    const step = await c.get('data').assets.uploaded(stored.asset.id, `analysis:${stored.asset.id}:${stored.asset.updatedAt}`);
    if (!step.ok) return refuse(c, step.reason);
    return answer(c, stored.asset.id, await launch(c.get('org').id, step.value));
  });

  /** L'artisan confirme l'échelle et la face avant (EF-21) : la conversion ne part qu'ici. */
  app.post('/v1/assets/:assetId/confirm', async (c) => {
    const stored = await load(c);
    if (!stored) return missing(c);
    const body = confirmAssetRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Unité, cote ou face avant invalide.');
    const { analysis } = stored.asset;
    if (!analysis) return refuse(c, 'not_ready');

    // L'échelle et les cotes sont calculées ici, sur les cotes lues par l'analyse.
    const { scale, front, furnitureKind } = body.data;
    const unitScale =
      scale.mode === 'unit' ? UNIT_TO_METERS[scale.unit] : scaleFromKnownDimension(analysis.rawSize[sourceAxis(scale.axis, front)], scale.value).scale;
    const dimensions = dimensionsSchema.safeParse(scaledSize(analysis.rawSize, unitScale, front));
    if (!dimensions.success) return fail(c, 400, 'invalid_request', 'Avec cette unité, le meuble aurait une taille impossible.');

    const step = await c
      .get('data')
      .assets.confirm(stored.asset.id, { unitScale, front, furnitureKind, dimensions: dimensions.data }, `conversion:${stored.asset.id}:${stored.asset.updatedAt}`);
    if (!step.ok) return refuse(c, step.reason);
    return answer(c, stored.asset.id, await launch(c.get('org').id, step.value));
  });

  async function fileLink(c: Context, stored: StoredAsset, kind: string, allowOriginal: boolean): Promise<Response> {
    const parsed = assetFileKindSchema.safeParse(kind);
    if (!parsed.success || (parsed.data === 'original' && !allowOriginal)) return missing(c);
    if (parsed.data === 'original') {
      const link = await files.downloadUrl(stored.originalKey, DOWNLOAD_TTL);
      return c.json({ ...link, sizeBytes: stored.asset.sizeBytes, sha256: stored.asset.sha256 } satisfies AssetFileResponse);
    }
    const key = stored.keys[parsed.data];
    const derivative = stored.asset.derivatives.find((candidate) => candidate.kind === parsed.data);
    if (!key || !derivative) return missing(c);
    const link = await files.downloadUrl(key, DOWNLOAD_TTL);
    return c.json({ ...link, sizeBytes: derivative.sizeBytes, sha256: derivative.sha256 } satisfies AssetFileResponse);
  }

  /** Lien signé de courte durée vers l'original (EF-24) ou un modèle converti. */
  app.get('/v1/assets/:assetId/files/:kind', async (c) => {
    const stored = await load(c);
    return stored ? fileLink(c, stored, c.req.param('kind'), true) : missing(c);
  });

  /* ── Client final ──────────────────────────────────────────────────────────────────── */

  // Le client ne reçoit que les modèles convertis d'un fichier présent dans une version partagée
  // de SON projet. Jamais l'original, qui reste à l'atelier.
  app.get('/v1/guest/projects/:projectId/assets/:assetId/files/:kind', async (c) => {
    const ids = z.object({ projectId: uuid, assetId: uuid }).safeParse({ projectId: c.req.param('projectId'), assetId: c.req.param('assetId') });
    const kind = c.req.param('kind');
    if (!ids.success || kind === 'preview') return missing(c);
    const stored = await c.get('data').assets.guestAsset(ids.data.projectId, ids.data.assetId);
    return stored ? fileLink(c, stored, kind, false) : missing(c);
  });

  /* ── Visiteur de la vitrine ────────────────────────────────────────────────────────── */

  // Sans session : seulement les modèles convertis d'un fichier contenu dans un meuble PUBLIÉ
  // par un atelier actif. Ni l'original ni l'aperçu d'analyse.
  app.get('/public/showcases/:slug/items/:itemId/assets/:assetId/files/:kind', async (c) => {
    const ids = z
      .object({ slug: orgSlugSchema, itemId: uuid, assetId: uuid })
      .safeParse({ slug: c.req.param('slug'), itemId: c.req.param('itemId'), assetId: c.req.param('assetId') });
    const kind = c.req.param('kind');
    if (!ids.success || kind === 'preview') return missing(c);
    const stored = await backend.public.asset(ids.data.slug, ids.data.itemId, ids.data.assetId);
    return stored ? fileLink(c, stored, kind, false) : missing(c);
  });
}
