import {
  commentRequestSchema,
  createProjectRequestSchema,
  createVariantRequestSchema,
  decisionRequestSchema,
  inviteGuestRequestSchema,
  MAX_GUESTS_PER_PROJECT,
  shareVersionRequestSchema,
  surveyRequestSchema,
  updateProjectRequestSchema,
  type ApiErrorCode,
  type GuestGuideResponse,
  type InviteGuestResponse,
  type ProjectDetail,
} from '@spacefit/contracts';
import { computeFitVerdict } from '@spacefit/core/fit';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { fail, readJson, type Env } from './http';
import type { Mailer, MailOutcome } from './mailer';
import { MEASURE_REFUSALS, measureCreation } from './measureCreation';
import type { ProjectFailure } from './ports';

const uuid = z.uuid();

const FAILURE_RESPONSES: Record<ProjectFailure, [404 | 409 | 400, ApiErrorCode, string]> = {
  not_found: [404, 'not_found', 'Projet introuvable.'],
  in_production: [409, 'in_production', 'Ce projet est en fabrication : sa version est verrouillée.'],
  creation_missing: [409, 'creation_missing', 'La création de cette variante est introuvable dans l’atelier.'],
  not_ready: [409, 'not_ready', 'Il manque une étape : version approuvée par le client, puis relevé sur place.'],
  superseded: [409, 'superseded', 'Cette version a été remplacée par une plus récente.'],
  stale: [409, 'conflict', 'La création a changé pendant le partage. Réessayez.'],
  invalid: [400, 'invalid_request', 'Requête invalide.'],
};

function refuse(c: Context, reason: ProjectFailure): Response {
  const [status, code, message] = FAILURE_RESPONSES[reason];
  return fail(c, status, code, message);
}

/**
 * Routes des projets clients. Côté atelier (`/v1/projects`), l'organisation active est déjà
 * vérifiée et chaque route relit le projet DANS cette organisation avant d'agir. Côté client
 * final (`/v1/guest`), aucune organisation : la base vérifie l'invitation pour ce projet.
 */
export function registerProjectRoutes(app: Hono<Env>, mail: { mailer: Mailer; webUrl: string | undefined }): void {
  /** Projet de l'organisation active, ou `null` (identifiant invalide compris). */
  async function load(c: Context<Env>): Promise<ProjectDetail | null> {
    const id = uuid.safeParse(c.req.param('projectId'));
    return id.success ? c.get('data').projects.get(c.get('org').id, id.data) : null;
  }
  const missing = (c: Context): Response => refuse(c, 'not_found');

  app.get('/v1/projects', async (c) => c.json({ projects: await c.get('data').projects.list(c.get('org').id) }));

  app.post('/v1/projects', async (c) => {
    const body = createProjectRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Titre ou cotes du projet invalides.');
    const projects = c.get('data').projects;
    const { space, door, ...rest } = body.data;
    const id = await projects.create(c.get('org').id, { ...rest, ...(space ? { space } : {}), ...(door ? { door } : {}) });
    if (id === 'limit_reached') return fail(c, 403, 'limit_reached', 'Nombre maximal de projets actifs atteint pour cet atelier.');
    const created = await projects.get(c.get('org').id, id);
    return created ? c.json(created, 201) : missing(c);
  });

  app.get('/v1/projects/:projectId', async (c) => {
    const project = await load(c);
    return project ? c.json(project) : missing(c);
  });

  app.patch('/v1/projects/:projectId', async (c) => {
    const project = await load(c);
    if (!project) return missing(c);
    const body = updateProjectRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Titre ou cotes du projet invalides.');
    const { title, clientName, space, door } = body.data;
    const projects = c.get('data').projects;
    const result = await projects.update(c.get('org').id, project.id, {
      ...(title === undefined ? {} : { title }),
      ...(clientName === undefined ? {} : { clientName }),
      ...(space === undefined ? {} : { space }),
      ...(door === undefined ? {} : { door }),
    });
    if (!result.ok) return refuse(c, result.reason);
    const updated = await projects.get(c.get('org').id, project.id);
    return updated ? c.json(updated) : missing(c);
  });

  app.post('/v1/projects/:projectId/variants', async (c) => {
    const project = await load(c);
    if (!project) return missing(c);
    const body = createVariantRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom ou création de la variante invalide.');
    const data = c.get('data');
    const creation = await data.getCreation(c.get('org').id, body.data.creationId);
    if (!creation || creation.deletedAt !== null) return refuse(c, 'creation_missing');
    const result = await data.projects.addVariant(c.get('org').id, project.id, body.data);
    return result.ok ? c.json(await data.projects.get(c.get('org').id, project.id), 201) : refuse(c, result.reason);
  });

  /** Fige la création de la variante en une nouvelle version et la partage (EF-03). */
  app.post('/v1/projects/:projectId/variants/:variantId/versions', async (c) => {
    const project = await load(c);
    const variant = project?.variants.find((candidate) => candidate.id === c.req.param('variantId'));
    if (!project || !variant) return missing(c);
    const body = shareVersionRequestSchema.safeParse((await readJson(c)) ?? {});
    if (!body.success) return fail(c, 400, 'invalid_request', 'Note de version trop longue.');
    const data = c.get('data');

    // Les cotes sont mesurées ICI, sur le document lu en base, jamais reprises de la requête.
    // La base refuse si la création a bougé entre la mesure et le gel : on remesure une fois.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const measured = await measureCreation(data, c.get('org').id, variant.creationId);
      if (!measured.ok) {
        const [status, code, message] = MEASURE_REFUSALS[measured.reason];
        return fail(c, status, code, message);
      }
      const result = await data.projects.shareVersion(variant.id, measured.revision, body.data.note, measured.dimensions);
      if (result.ok) return c.json(result.value, 201);
      if (result.reason !== 'stale') return refuse(c, result.reason);
    }
    return refuse(c, 'stale');
  });

  app.get('/v1/projects/:projectId/versions/:versionId', async (c) => {
    const ids = z.object({ projectId: uuid, versionId: uuid }).safeParse(c.req.param());
    if (!ids.success) return missing(c);
    const version = await c.get('data').projects.getVersion(c.get('org').id, ids.data.projectId, ids.data.versionId);
    return version ? c.json(version) : fail(c, 404, 'not_found', 'Version introuvable.');
  });

  app.post('/v1/projects/:projectId/guests', async (c) => {
    const project = await load(c);
    if (!project) return missing(c);
    const body = inviteGuestRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Adresse e-mail invalide.');
    const known = project.guests.some((guest) => guest.email === body.data.email);
    if (!known && project.guests.length >= MAX_GUESTS_PER_PROJECT) return fail(c, 403, 'limit_reached', 'Nombre maximal d’invités atteint pour ce projet.');
    const result = await c.get('data').projects.inviteGuest(project.id, body.data.email, body.data.name);
    if (!result.ok) return refuse(c, result.reason);
    const guest = result.value;

    // L'invitation est enregistrée ; l'e-mail est un service en plus. S'il échoue, l'artisan le voit
    // et garde le lien à transmettre lui-même. Le lien est construit ici, jamais reçu du navigateur.
    let invitation: MailOutcome = 'skipped';
    if (mail.webUrl) {
      invitation = await mail.mailer.sendInvitation({
        to: guest.email,
        guestName: guest.name,
        workshop: c.get('org').name,
        projectTitle: project.title,
        link: `${mail.webUrl.replace(/\/+$/, '')}/#/client/${project.id}?e=${encodeURIComponent(guest.email)}`,
        idempotencyKey: `invitation/${guest.id}/${guest.expiresAt}`,
      });
    }
    return c.json({ ...guest, invitation } satisfies InviteGuestResponse, 201);
  });

  app.delete('/v1/projects/:projectId/guests/:guestId', async (c) => {
    const project = await load(c);
    const guest = project?.guests.find((candidate) => candidate.id === c.req.param('guestId'));
    if (!project || !guest) return missing(c);
    const result = await c.get('data').projects.revokeGuest(guest.id);
    return result.ok ? c.json({ ok: true }) : refuse(c, result.reason);
  });

  app.post('/v1/projects/:projectId/comments', async (c) => {
    const project = await load(c);
    if (!project) return missing(c);
    const body = commentRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Message vide ou trop long.');
    const result = await c.get('data').projects.addComment(project.id, body.data.versionId, body.data.body);
    return result.ok ? c.json(result.value, 201) : refuse(c, result.reason);
  });

  /** Relevé sur place (EF-06). Refusé si le meuble approuvé ne tient plus dans les cotes réelles. */
  app.post('/v1/projects/:projectId/survey', async (c) => {
    const project = await load(c);
    if (!project) return missing(c);
    const body = surveyRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Cotes relevées invalides.');
    const approved = project.variants.flatMap((variant) => variant.versions).find((version) => version.id === project.approvedVersionId);
    if (!approved) return refuse(c, 'not_ready');
    if (computeFitVerdict(approved.dimensions, body.data.space, body.data.door).status === 'no') {
      return fail(c, 409, 'does_not_fit', 'Avec ces cotes, le meuble approuvé ne passe plus : créez une nouvelle version.');
    }
    const projects = c.get('data').projects;
    const result = await projects.confirmSurvey(project.id, body.data.space, body.data.door);
    return result.ok ? c.json(await projects.get(c.get('org').id, project.id)) : refuse(c, result.reason);
  });

  app.post('/v1/projects/:projectId/production', async (c) => {
    const project = await load(c);
    if (!project) return missing(c);
    const projects = c.get('data').projects;
    const result = await projects.startProduction(project.id);
    return result.ok ? c.json(await projects.get(c.get('org').id, project.id)) : refuse(c, result.reason);
  });

  /* ── Client final ──────────────────────────────────────────────────────────────────── */

  // Même réponse pour un projet inconnu, un lien expiré et un accès retiré : rien ne fuit.
  const closed = (c: Context): Response => fail(c, 404, 'not_found', 'Ce lien n’est plus valable, ou il n’est pas pour cette adresse.');

  app.get('/v1/guest/projects/:projectId', async (c) => {
    const id = uuid.safeParse(c.req.param('projectId'));
    const project = id.success ? await c.get('data').projects.guestProject(id.data) : null;
    return project ? c.json(project) : closed(c);
  });

  /** Carte d'accueil du client : lue à l'ouverture du projet, notée vue une fois fermée. */
  app.get('/v1/guest/projects/:projectId/guide', async (c) => {
    const id = uuid.safeParse(c.req.param('projectId'));
    const seen = id.success ? await c.get('data').projects.guestGuide(id.data, false) : null;
    return seen === null ? closed(c) : c.json({ seen } satisfies GuestGuideResponse);
  });

  app.post('/v1/guest/projects/:projectId/guide', async (c) => {
    const id = uuid.safeParse(c.req.param('projectId'));
    const seen = id.success ? await c.get('data').projects.guestGuide(id.data, true) : null;
    return seen === null ? closed(c) : c.json({ seen } satisfies GuestGuideResponse);
  });

  app.post('/v1/guest/projects/:projectId/comments', async (c) => {
    const id = uuid.safeParse(c.req.param('projectId'));
    if (!id.success) return closed(c);
    const body = commentRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Message vide ou trop long.');
    const result = await c.get('data').projects.guestComment(id.data, body.data.versionId, body.data.body);
    if (result.ok) return c.json(result.value, 201);
    return result.reason === 'not_found' ? closed(c) : refuse(c, result.reason);
  });

  /** Approbation ou demande de changement, sur une version précise (EF-05). */
  app.post('/v1/guest/projects/:projectId/decision', async (c) => {
    const id = uuid.safeParse(c.req.param('projectId'));
    if (!id.success) return closed(c);
    const body = decisionRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Décision invalide. Une demande de changement doit dire lequel.');
    const result = await c.get('data').projects.guestDecide(id.data, body.data.versionId, body.data.decision, body.data.comment);
    if (result.ok) return c.json(result.value, 201);
    return result.reason === 'not_found' ? closed(c) : refuse(c, result.reason);
  });
}
