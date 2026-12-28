import {
  createOrganizationRequestSchema,
  creationIdSchema,
  MAX_DOCUMENT_BYTES,
  ORG_HEADER,
  putCreationRequestSchema,
  type CreationConflict,
  type ListCreationsResponse,
  type MeResponse,
} from '@spacefit/contracts';
import { isSceneDocument } from '@spacefit/core/scene/validate';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { fail, readJson, type Env } from './http';
import type { Backend, CreationWrite } from './ports';
import { noMailer, type Mailer } from './mailer';
import { registerAssetRoutes, type AssetOptions } from './assetRoutes';
import { registerProjectRoutes } from './projectRoutes';

export interface AppOptions {
  /** Origines autorisées à appeler l'API depuis un navigateur. Aucune par défaut. */
  allowedOrigins: readonly string[];
  /** Envoi des e-mails. Absent : rien n'est envoyé, l'artisan transmet le lien lui-même. */
  mailer?: Mailer;
  /** Adresse publique du front, pour les liens des e-mails. Absente : aucune invitation n'est envoyée. */
  webUrl?: string;
  /** Stockage et convertisseur des fichiers importés. Absents : l'import est fermé (503). */
  assets?: AssetOptions;
}

const encoder = new TextEncoder();

/**
 * Construit l'API. Deuxième barrière d'isolation (la première est la RLS) : l'organisation
 * active est TOUJOURS choisie parmi les adhésions lues en base pour l'utilisateur
 * authentifié. Un identifiant d'organisation venu de la requête ne sert qu'à désigner
 * l'une de ces adhésions ; s'il n'en fait pas partie, la requête est refusée.
 */
export function createApp(backend: Backend, options: AppOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.use(
    '*',
    cors({
      origin: (origin) => (options.allowedOrigins.includes(origin) ? origin : null),
      allowHeaders: ['authorization', 'content-type', ORG_HEADER],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }),
  );

  app.onError((error, c) => {
    console.error(error);
    return fail(c, 500, 'internal', 'Erreur interne.');
  });
  app.notFound((c) => fail(c, 404, 'not_found', 'Route inconnue.'));

  app.get('/v1/health', (c) => c.json({ ok: true }));

  /* ── Session ───────────────────────────────────────────────────────────────────────── */

  app.use('/v1/*', async (c, next) => {
    if (c.req.path === '/v1/health') return next();
    const header = c.req.header('authorization') ?? '';
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
    const user = token ? await backend.authenticate(token) : null;
    if (!token || !user) return fail(c, 401, 'unauthenticated', 'Session absente ou expirée.');
    const data = backend.forUser(token, user);
    c.set('user', user);
    c.set('data', data);
    c.set('organizations', await data.listOrganizations());
    return next();
  });

  app.get('/v1/me', (c) => {
    const user = c.get('user');
    return c.json({ userId: user.id, email: user.email, organizations: c.get('organizations') } satisfies MeResponse);
  });

  app.post('/v1/organizations', async (c) => {
    const body = createOrganizationRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom ou identifiant d’organisation invalide.');
    const result = await c.get('data').createOrganization(body.data);
    if (!result.ok) {
      return result.reason === 'slug_taken'
        ? fail(c, 409, 'slug_taken', 'Cet identifiant est déjà utilisé.')
        : fail(c, 403, 'limit_reached', 'Nombre maximal d’organisations atteint.');
    }
    return c.json(result.organization, 201);
  });

  /* ── Organisation active ───────────────────────────────────────────────────────────── */

  for (const path of ['/v1/creations', '/v1/creations/*', '/v1/projects', '/v1/projects/*', '/v1/assets', '/v1/assets/*']) app.use(path, requireOrganization);

  async function requireOrganization(c: Context<Env>, next: () => Promise<void>): Promise<Response | void> {
    const organizations = c.get('organizations');
    if (organizations.length === 0) return fail(c, 403, 'no_organization', 'Aucune organisation pour ce compte.');
    const requested = c.req.header(ORG_HEADER);
    if (requested === undefined) {
      const only = organizations.length === 1 ? organizations[0] : undefined;
      if (!only) return fail(c, 400, 'organization_required', 'Précisez l’organisation active.');
      c.set('org', only);
    } else {
      const match = organizations.find((organization) => organization.id === requested);
      // Même réponse que l'organisation existe ou non : on ne révèle rien sur celles des autres.
      if (!match) return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
      c.set('org', match);
    }
    return next();
  }

  /* ── Créations ─────────────────────────────────────────────────────────────────────── */

  app.get('/v1/creations', async (c) => {
    const creations = await c.get('data').listCreations(c.get('org').id);
    return c.json({ creations } satisfies ListCreationsResponse);
  });

  app.get('/v1/creations/:id', async (c) => {
    const id = creationIdSchema.safeParse(c.req.param('id'));
    if (!id.success) return fail(c, 400, 'invalid_request', 'Identifiant de création invalide.');
    const creation = await c.get('data').getCreation(c.get('org').id, id.data);
    return creation ? c.json(creation) : fail(c, 404, 'not_found', 'Création introuvable.');
  });

  app.put('/v1/creations/:id', async (c) => {
    const id = creationIdSchema.safeParse(c.req.param('id'));
    if (!id.success) return fail(c, 400, 'invalid_request', 'Identifiant de création invalide.');
    // Refus avant lecture : le corps d'une requête trop lourde n'est jamais chargé en mémoire.
    if (Number(c.req.header('content-length') ?? 0) > MAX_DOCUMENT_BYTES * 2) {
      return fail(c, 413, 'invalid_document', 'Création trop volumineuse.');
    }
    const body = putCreationRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Requête invalide.');

    const { document, baseRevision } = body.data;
    if (encoder.encode(JSON.stringify(document)).byteLength > MAX_DOCUMENT_BYTES) {
      return fail(c, 413, 'invalid_document', 'Création trop volumineuse.');
    }
    if (!isSceneDocument(document) || document.id !== id.data) {
      return fail(c, 400, 'invalid_document', 'Ce document n’est pas une création SpaceFit valide.');
    }

    const write: CreationWrite = {
      id: id.data,
      name: document.name.trim().slice(0, 120) || 'Sans titre',
      schemaVersion: document.schemaVersion,
      document,
      deleted: body.data.deleted ?? false,
    };
    const data = c.get('data');
    const orgId = c.get('org').id;

    if (baseRevision === 0) {
      const inserted = await data.insertCreation(orgId, write);
      if (inserted !== 'exists') return c.json(inserted, 201);
    } else {
      const updated = await data.updateCreation(orgId, write, baseRevision);
      if (updated) return c.json(updated);
    }

    // Écriture refusée : la création a changé ailleurs. L'appareil reçoit l'état du serveur.
    const current = await data.getCreation(orgId, write.id);
    if (!current) return fail(c, 404, 'not_found', 'Création introuvable.');
    return c.json(
      { error: { code: 'conflict', message: 'Cette création a été modifiée sur un autre appareil.' }, current } satisfies CreationConflict,
      409,
    );
  });

  registerProjectRoutes(app, { mailer: options.mailer ?? noMailer, webUrl: options.webUrl });
  registerAssetRoutes(app, backend, options.assets);

  return app;
}
