import {
  attachRenderRequestSchema,
  createRenderRequestSchema,
  MAX_RENDER_MODEL_BYTES,
  RENDER_SIZES,
  RENDER_TOLERANCE_M,
  renderReportSchema,
  type CreateRenderResponse,
  type GuestRendersResponse,
  type ListRendersResponse,
  type Render,
  type RenderFileResponse,
  type RenderJobPayload,
} from '@spacefit/contracts';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { renderKey, type FileStore } from './files';
import { fail, readJson, type Env } from './http';
import type { Backend, RenderReportOutcome } from './ports';

/**
 * Lance un rendu. Même interface pour le worker Blender sur Modal et le mode simulé : l'API ne
 * fait jamais elle-même de calcul 3D lourd.
 */
export interface RenderLauncher {
  /** `false` si le moteur de rendu est injoignable : le rendu est alors clos et son unité rendue. */
  launch(payload: RenderJobPayload, outputKey: string): Promise<boolean>;
}

export interface RenderOptions {
  files: FileStore;
  /** `mock` : rendu simulé. `null` : aucun moteur configuré, les rendus sont fermés. */
  launcher: RenderLauncher | 'mock' | null;
}

/** Lien d'envoi du modèle et liens remis au worker : courts, valables pour une clé et une opération. */
const UPLOAD_TTL = 10 * 60;
const WORKER_TTL = 25 * 60;
const DOWNLOAD_TTL = 5 * 60;

/**
 * Coût d'une seconde de rendu, en dollars : GPU A10 en région UE de Modal (0,000275 $ majoré de
 * 15 %), plus processeur et mémoire (relevé le 31/12/2026). Sert à tenir la dépense réelle du mois.
 */
export const RENDER_USD_PER_SECOND = 0.0004;

const uuid = z.uuid();
const length = z.number().positive().max(100);
/** Ce que le rappel d'un rendu porte dans son lien signé : de quoi vérifier le résultat sans session. */
const callbackGrant = z.object({ r: z.uuid(), o: z.uuid(), w: length, d: length, h: length });
type CallbackGrant = z.infer<typeof callbackGrant>;

/** Image PNG d'un pixel, pour le rendu simulé. */
const MOCK_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwGAWjR9awAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0));

export function httpRenderLauncher(config: { url: string; token?: string; fetch?: typeof fetch }): RenderLauncher {
  const send = config.fetch ?? fetch;
  return {
    async launch(payload) {
      try {
        const response = await send(config.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(config.token ? { authorization: `Bearer ${config.token}` } : {}) },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        });
        return response.ok;
      } catch (error) {
        console.error('render worker unreachable', error);
        return false;
      }
    },
  };
}

/**
 * Routes des rendus photoréalistes (EF-34).
 *
 *   atelier  `/v1/renders…`              session et organisation vérifiées
 *   worker   `/renders/:token/report`    aucun compte : lien signé du rendu + secret du rendu, vérifié par la base
 *
 * Trois temps : réserver (la base compte l'unité), envoyer le modèle par lien signé, lancer.
 * Un rendu qui échoue, où que ce soit, rend son unité.
 */
export function registerRenderRoutes(app: Hono<Env>, backend: Backend, options: RenderOptions | undefined): void {
  const files = options?.files;
  const launcher: RenderLauncher | null = !options ? null : options.launcher === 'mock' ? mockLauncher() : options.launcher;
  const enabled = files !== undefined && launcher !== null;
  const closed = (c: Context): Response => fail(c, 503, 'renderer_unavailable', 'Le rendu photoréaliste n’est pas disponible pour le moment.');
  const missing = (c: Context): Response => fail(c, 404, 'not_found', 'Rendu introuvable.');

  /* ── Résultat d'un rendu ───────────────────────────────────────────────────────────── */

  async function complete(grant: CallbackGrant, secret: string, body: unknown): Promise<RenderReportOutcome | 'invalid'> {
    const report = renderReportSchema.safeParse(body);
    const refuse = (reason: string, computeSeconds = 0): Promise<RenderReportOutcome> =>
      backend.worker.reportRender(grant.r, secret, false, { reason, computeSeconds, costUsd: cost(computeSeconds) });
    if (!report.success) {
      await refuse('failed');
      return 'invalid';
    }
    if (!report.data.ok) return refuse(report.data.reason, report.data.computeSeconds ?? 0);
    const { measured, computeSeconds } = report.data;
    // La fidélité est vérifiée ICI, quoi qu'en dise le worker : le modèle rendu a les cotes annoncées.
    const gap = Math.max(Math.abs(measured.width - grant.w), Math.abs(measured.depth - grant.d), Math.abs(measured.height - grant.h));
    if (gap > RENDER_TOLERANCE_M) return refuse('dimension_mismatch', computeSeconds);
    // La taille de l'image est celle du stockage, pas celle qu'annonce le worker.
    const stored = await files?.head(renderKey(grant.o, grant.r, 'image'));
    if (!stored || stored.size <= 0) return refuse('image_missing', computeSeconds);
    return backend.worker.reportRender(grant.r, secret, true, { computeSeconds, costUsd: cost(computeSeconds), outputBytes: stored.size });
  }

  const cost = (seconds: number): number => Math.round(seconds * RENDER_USD_PER_SECOND * 1e6) / 1e6;

  async function reportByToken(token: string, secret: string, body: unknown): Promise<RenderReportOutcome | 'invalid'> {
    const grant = callbackGrant.safeParse(await files?.verify(token));
    return grant.success ? complete(grant.data, secret, body) : 'not_found';
  }

  function mockLauncher(): RenderLauncher {
    return {
      // Rendu SIMULÉ (`RENDER_MODE=mock`) : aucun calcul. Mots-clés dans le nom, pour jouer les
      // refus : `panne` (échec du moteur), `deforme` (cotes relues différentes).
      async launch(payload, outputKey) {
        const label = decodeURIComponent(new URL(payload.callbackUrl).searchParams.get('label') ?? '').toLowerCase();
        const token = /\/renders\/([^/]+)\/report$/.exec(new URL(payload.callbackUrl).pathname)?.[1] ?? '';
        if (label.includes('panne')) {
          await reportByToken(token, payload.callbackSecret, { ok: false, reason: 'renderer_failed', computeSeconds: 2 });
          return true;
        }
        await files?.put(outputKey, MOCK_PNG);
        const shift = label.includes('deforme') ? 0.005 : 0;
        await reportByToken(token, payload.callbackSecret, { ok: true, measured: { ...payload.dimensions, height: payload.dimensions.height + shift }, computeSeconds: 8 });
        return true;
      },
    };
  }

  app.post('/renders/:token/report', async (c) => {
    const secret = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    if (!secret) return fail(c, 401, 'unauthenticated', 'Secret du rendu manquant.');
    const outcome = await reportByToken(c.req.param('token'), secret, await readJson(c));
    if (outcome === 'not_found') return missing(c);
    if (outcome === 'invalid') return fail(c, 400, 'invalid_request', 'Résultat illisible : le rendu est clos en échec.');
    return c.json({ outcome });
  });

  /* ── Atelier ───────────────────────────────────────────────────────────────────────── */

  app.get('/v1/renders', async (c) => {
    const data = c.get('data').renders;
    const orgId = c.get('org').id;
    const [usage, renders] = await Promise.all([data.usage(orgId), data.list(orgId)]);
    if (!usage || !renders) return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
    return c.json({ enabled, usage, renders } satisfies ListRendersResponse);
  });

  /** Réserve un rendu et rend le lien d'envoi du modèle. Rien n'est calculé ici. */
  app.post('/v1/renders', async (c) => {
    const body = createRenderRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Demande de rendu invalide.');
    if (!files || !launcher) return closed(c);
    const data = c.get('data').renders;
    const orgId = c.get('org').id;
    const { label, recipe, dimensions, idempotencyKey } = body.data;
    const created = await data.create(orgId, { idempotencyKey, label, recipe, dimensions });
    if (!created.ok) {
      switch (created.reason) {
        case 'quota_reached':
          return fail(c, 403, 'render_quota_reached', 'Le nombre de rendus du mois est atteint.');
        case 'paused':
          return fail(c, 503, 'renders_paused', 'Les rendus sont en pause pour tous les ateliers jusqu’au mois prochain.');
        case 'duplicate':
          return fail(c, 409, 'conflict', 'Ce rendu a déjà été demandé.');
        case 'forbidden':
          return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
        case 'invalid':
          return fail(c, 400, 'invalid_request', 'Demande de rendu invalide.');
      }
    }
    const upload = await files.uploadTarget(created.inputKey, { maxBytes: MAX_RENDER_MODEL_BYTES, ttlSeconds: UPLOAD_TTL, immutable: true });
    const usage = await data.usage(orgId);
    if (!usage) return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
    return c.json({ render: created.render, upload, usage } satisfies CreateRenderResponse, 201);
  });

  async function load(c: Context<Env>) {
    const id = uuid.safeParse(c.req.param('renderId'));
    const stored = id.success ? await c.get('data').renders.get(id.data) : null;
    // Un rendu d'un autre atelier de l'utilisateur n'est pas celui de l'atelier actif.
    return stored && stored.orgId === c.get('org').id ? stored : null;
  }

  /** Le modèle est envoyé : le rendu part. S'il ne peut pas partir, il est clos et son unité rendue. */
  app.post('/v1/renders/:renderId/start', async (c) => {
    if (!files || !launcher) return closed(c);
    const stored = await load(c);
    if (!stored) return missing(c);
    if (!(await files.head(stored.inputKey))) return fail(c, 409, 'upload_missing', 'Le modèle n’a pas été envoyé.');
    const started = await c.get('data').renders.start(stored.render.id);
    if (!started.ok) return started.reason === 'not_found' ? missing(c) : fail(c, 409, 'not_ready', 'Ce rendu est déjà lancé ou clos.');

    const { render, secret } = started;
    const { width, depth, height } = render.dimensions;
    const callback = await files.sign({ r: render.id, o: stored.orgId, w: width, d: depth, h: height }, WORKER_TTL);
    const output = await files.uploadTarget(started.outputKey, { maxBytes: 40 * 1024 * 1024, ttlSeconds: WORKER_TTL, immutable: false });
    const payload: RenderJobPayload = {
      kind: 'render',
      renderId: render.id,
      recipe: render.recipe,
      size: RENDER_SIZES[render.recipe.format],
      dimensions: render.dimensions,
      toleranceM: RENDER_TOLERANCE_M,
      input: { url: (await files.downloadUrl(started.inputKey, WORKER_TTL)).url },
      output: { url: output.url, headers: output.headers },
      // Le nom du meuble ne part pas chez le worker ; il ne sert qu'au rendu simulé.
      callbackUrl: `${files.publicUrl}/renders/${callback.token}/report${options?.launcher === 'mock' ? `?label=${encodeURIComponent(render.label)}` : ''}`,
      callbackSecret: secret,
      deadlineAt: started.deadlineAt,
    };
    let launched = false;
    try {
      launched = await launcher.launch(payload, started.outputKey);
    } catch (error) {
      console.error(error);
    }
    if (!launched) {
      await backend.worker.reportRender(render.id, secret, false, { reason: 'renderer_unavailable', computeSeconds: 0, costUsd: 0 });
      return fail(c, 503, 'renderer_unavailable', 'Le moteur de rendu est injoignable. Ce rendu n’est pas décompté.');
    }
    const current = await c.get('data').renders.get(render.id);
    return current ? c.json(current.render satisfies Render) : missing(c);
  });

  /** Lien signé de courte durée vers l'image d'un rendu réussi. */
  app.get('/v1/renders/:renderId/file', async (c) => {
    if (!files) return closed(c);
    const stored = await load(c);
    if (!stored || stored.render.state !== 'succeeded' || stored.render.sizeBytes === null) return missing(c);
    const link = await files.downloadUrl(stored.outputKey, DOWNLOAD_TTL);
    return c.json({ ...link, sizeBytes: stored.render.sizeBytes } satisfies RenderFileResponse);
  });

  /** Joint le rendu à une version figée d'un projet : son client invité le verra. `null` le détache. */
  app.put('/v1/renders/:renderId/version', async (c) => {
    const body = attachRenderRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Version invalide.');
    const stored = await load(c);
    if (!stored) return missing(c);
    const attached = await c.get('data').renders.attach(stored.render.id, body.data.versionId);
    if (attached.ok) return c.json(attached.render satisfies Render);
    if (attached.reason === 'mismatch') return fail(c, 409, 'render_mismatch', 'Ce rendu n’a pas les cotes de cette version.');
    if (attached.reason === 'not_ready') return fail(c, 409, 'not_ready', 'Seul un rendu réussi se joint à une version.');
    return missing(c);
  });

  /* ── Client final ──────────────────────────────────────────────────────────────────── */

  // Le client ne voit que les rendus joints à la dernière version figée d'une variante de SON projet.
  const gone = (c: Context): Response => fail(c, 404, 'not_found', 'Ce lien n’est plus valable, ou il n’est pas pour cette adresse.');

  app.get('/v1/guest/projects/:projectId/renders', async (c) => {
    const id = uuid.safeParse(c.req.param('projectId'));
    const renders = id.success ? await c.get('data').renders.guestList(id.data) : null;
    return renders ? c.json({ renders } satisfies GuestRendersResponse) : gone(c);
  });

  app.get('/v1/guest/projects/:projectId/renders/:renderId/file', async (c) => {
    const ids = z.object({ projectId: uuid, renderId: uuid }).safeParse({ projectId: c.req.param('projectId'), renderId: c.req.param('renderId') });
    if (!files || !ids.success) return gone(c);
    const image = await c.get('data').renders.guestFile(ids.data.projectId, ids.data.renderId);
    if (!image) return gone(c);
    const link = await files.downloadUrl(image.outputKey, DOWNLOAD_TTL);
    return c.json({ ...link, sizeBytes: image.sizeBytes } satisfies RenderFileResponse);
  });
}
