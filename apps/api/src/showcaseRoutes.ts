import {
  MAX_GUESTS_PER_PROJECT,
  orgSlugSchema,
  publishShowcaseItemRequestSchema,
  workshopMaterialsSchema,
  replyQuoteRequestSchema,
  requestQuoteRequestSchema,
  type ApiErrorCode,
  type Quote,
  type ReplyQuoteResponse,
} from '@spacefit/contracts';
import type { Context, Hono } from 'hono';
import { isMaterialPresetId } from '@spacefit/core/scene/materials';
import { z } from 'zod';
import { fail, readJson, type Env } from './http';
import type { Mailer, MailOutcome } from './mailer';
import { MEASURE_REFUSALS, measureCreation } from './measureCreation';
import type { Backend, ShowcaseFailure, UserData } from './ports';

const uuid = z.uuid();

const FAILURE_RESPONSES: Record<ShowcaseFailure, [404 | 409 | 403 | 400 | 429, ApiErrorCode, string]> = {
  not_found: [404, 'not_found', 'Introuvable.'],
  creation_missing: [409, 'creation_missing', 'La création est introuvable dans l’atelier.'],
  stale: [409, 'conflict', 'La création a changé pendant la publication. Réessayez.'],
  limit_reached: [403, 'limit_reached', 'Nombre maximal de meubles publiés atteint pour cet atelier.'],
  outside_palette: [409, 'material_not_in_palette', 'Une matière proposée ne fait pas partie des matières de l’atelier.'],
  too_many: [429, 'too_many_requests', 'Trop de demandes pour aujourd’hui. Réessayez demain, ou écrivez directement à l’atelier.'],
  invalid: [400, 'invalid_request', 'Requête invalide.'],
};

function refuse(c: Context, reason: ShowcaseFailure): Response {
  const [status, code, message] = FAILURE_RESPONSES[reason];
  return fail(c, status, code, message);
}

export interface ShowcaseOptions {
  mailer: Mailer;
  webUrl: string | undefined;
}

/**
 * Ouvre un projet au nom du demandeur et l'invite : création du projet avec son emplacement,
 * variante sur la création du meuble, première version figée, invitation de 30 jours.
 * Chaque étape passe par les mêmes fonctions que l'écran des projets. `null` si l'une échoue.
 */
async function inviteRequester(data: UserData, orgId: string, quote: Quote): Promise<{ projectId: string; guestId: string; expiresAt: string } | null> {
  const projectId = await data.projects.create(orgId, { title: quote.itemName, clientName: quote.name, ...(quote.space ? { space: quote.space } : {}) });
  if (projectId === 'limit_reached') return null;
  const variant = await data.projects.addVariant(orgId, projectId, { label: 'Proposition', creationId: quote.creationId });
  if (!variant.ok) return null;
  const variantId = (await data.projects.get(orgId, projectId))?.variants[0]?.id;
  if (!variantId) return null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const measured = await measureCreation(data, orgId, quote.creationId);
    if (!measured.ok) return null;
    const shared = await data.projects.shareVersion(variantId, measured.revision, 'Version jointe au devis', measured.dimensions);
    if (shared.ok) break;
    if (shared.reason !== 'stale' || attempt === 1) return null;
  }
  const guest = await data.projects.inviteGuest(projectId, quote.email, quote.name);
  return guest.ok ? { projectId, guestId: guest.value.id, expiresAt: guest.value.expiresAt } : null;
}

/**
 * Vitrine publique et demandes de devis. Côté atelier (`/v1/showcase`, `/v1/quotes`),
 * l'organisation active est déjà vérifiée. Côté visiteur (`/public/…`), aucune session : la
 * base ne rend que ce qu'un atelier actif a publié.
 */
export function registerShowcaseRoutes(app: Hono<Env>, backend: Backend, options: ShowcaseOptions): void {
  const web = options.webUrl?.replace(/\/+$/, '');
  const missing = (c: Context): Response => fail(c, 404, 'not_found', 'Introuvable.');

  /* ── Atelier ───────────────────────────────────────────────────────────────────────── */

  app.get('/v1/showcase', async (c) => {
    const list = await c.get('data').showcase.list(c.get('org').id);
    return list ? c.json(list) : missing(c);
  });

  /** Publie une création, ou met à jour sa fiche. Les cotes sont mesurées ici, sur le document lu en base. */
  app.post('/v1/showcase/items', async (c) => {
    const body = publishShowcaseItemRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom, description ou matières invalides.');
    const data = c.get('data');
    const orgId = c.get('org').id;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const measured = await measureCreation(data, orgId, body.data.creationId);
      if (!measured.ok) {
        const [status, code, message] = MEASURE_REFUSALS[measured.reason];
        return fail(c, status, code, message);
      }
      const { creationId, ...rest } = body.data;
      const result = await data.showcase.publish(orgId, { creationId, expectedRevision: measured.revision, dimensions: measured.dimensions, ...rest });
      if (result.ok) return c.json(result.value, 201);
      if (result.reason !== 'stale') return refuse(c, result.reason);
    }
    return refuse(c, 'stale');
  });

  /** Palette de l'atelier : les matières qu'il travaille, parmi celles de la bibliothèque. */
  app.get('/v1/workshop/materials', async (c) => {
    const materials = await c.get('data').showcase.materials(c.get('org').id);
    return materials ? c.json({ materials }) : missing(c);
  });

  app.put('/v1/workshop/materials', async (c) => {
    const body = workshopMaterialsSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Liste de matières invalide.');
    // Seules les matières que le moteur sait rendre entrent dans une palette.
    const keys = body.data.materials.map((entry) => entry.material);
    if (!keys.every(isMaterialPresetId) || new Set(keys).size !== keys.length) return fail(c, 400, 'invalid_request', 'Matière inconnue, ou citée deux fois.');
    const result = await c.get('data').showcase.setMaterials(c.get('org').id, body.data.materials);
    return result.ok ? c.json({ materials: result.value }) : refuse(c, result.reason);
  });

  app.delete('/v1/showcase/items/:itemId', async (c) => {
    const id = uuid.safeParse(c.req.param('itemId'));
    if (!id.success) return missing(c);
    const result = await c.get('data').showcase.unpublish(id.data);
    return result.ok ? c.json(result.value) : refuse(c, result.reason);
  });

  app.get('/v1/quotes', async (c) => {
    const quotes = await c.get('data').showcase.quotes(c.get('org').id);
    return quotes ? c.json({ quotes }) : missing(c);
  });

  /** Réponse de l'artisan par un devis, avec ou sans invitation à l'essayer chez soi. */
  app.post('/v1/quotes/:quoteId/reply', async (c) => {
    const id = uuid.safeParse(c.req.param('quoteId'));
    const body = replyQuoteRequestSchema.safeParse(await readJson(c));
    if (!id.success) return missing(c);
    if (!body.success) return fail(c, 400, 'invalid_request', 'Réponse vide, ou champ trop long.');
    const data = c.get('data');
    const org = c.get('org');
    // La demande est relue DANS l'atelier actif avant toute écriture.
    const known = (await data.showcase.quotes(org.id))?.find((quote) => quote.id === id.data);
    if (!known) return missing(c);

    const replied = await data.showcase.reply(known.id, body.data);
    if (!replied.ok) return refuse(c, replied.reason);
    let quote = replied.value.quote;

    let invitation: ReplyQuoteResponse['invitation'] = 'not_requested';
    if (body.data.invite && quote.projectId === null) {
      const invited = await inviteRequester(data, org.id, quote);
      invitation = invited ? 'invited' : 'failed';
      if (invited) {
        const linked = await data.showcase.updateQuote(quote.id, { archive: false, projectId: invited.projectId });
        if (linked.ok) quote = linked.value;
        if (web) {
          await options.mailer.sendInvitation({
            to: quote.email,
            guestName: quote.name,
            workshop: org.name,
            projectTitle: quote.itemName,
            link: `${web}/#/client/${invited.projectId}?e=${encodeURIComponent(quote.email)}`,
            idempotencyKey: `invitation/${invited.guestId}/${invited.expiresAt}`,
          });
        }
      }
    }

    const link = web ? `${web}/#/devis/${replied.value.token}` : null;
    const mail: MailOutcome = link
      ? await options.mailer.sendQuoteReply({
          to: quote.email,
          requesterName: quote.name,
          workshop: org.name,
          itemName: quote.itemName,
          link,
          idempotencyKey: `quote-reply/${quote.id}/${quote.reply?.repliedAt ?? ''}`,
        })
      : 'skipped';
    // Sans e-mail parti, l'artisan reçoit le lien pour le transmettre lui-même.
    return c.json({ quote, mail, invitation, link: mail === 'sent' ? null : link } satisfies ReplyQuoteResponse);
  });

  app.post('/v1/quotes/:quoteId/archive', async (c) => {
    const id = uuid.safeParse(c.req.param('quoteId'));
    if (!id.success) return missing(c);
    const known = (await c.get('data').showcase.quotes(c.get('org').id))?.some((quote) => quote.id === id.data);
    if (!known) return missing(c);
    const result = await c.get('data').showcase.updateQuote(id.data, { archive: true, projectId: null });
    return result.ok ? c.json(result.value) : refuse(c, result.reason);
  });

  /* ── Visiteur, sans compte ─────────────────────────────────────────────────────────── */

  app.get('/public/showcases/:slug', async (c) => {
    const slug = orgSlugSchema.safeParse(c.req.param('slug'));
    const showcase = slug.success ? await backend.public.showcase(slug.data) : null;
    return showcase ? c.json(showcase) : missing(c);
  });

  app.get('/public/showcases/:slug/items/:itemId', async (c) => {
    const slug = orgSlugSchema.safeParse(c.req.param('slug'));
    const id = uuid.safeParse(c.req.param('itemId'));
    const item = slug.success && id.success ? await backend.public.item(slug.data, id.data) : null;
    return item ? c.json(item) : missing(c);
  });

  app.post('/public/showcases/:slug/items/:itemId/quotes', async (c) => {
    const slug = orgSlugSchema.safeParse(c.req.param('slug'));
    const id = uuid.safeParse(c.req.param('itemId'));
    if (!slug.success || !id.success) return missing(c);
    if (Number(c.req.header('content-length') ?? 0) > 16_384) return fail(c, 413, 'invalid_request', 'Demande trop longue.');
    const body = requestQuoteRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom, e-mail ou message invalide.');
    // Champ piège rempli : un robot. On répond comme si tout allait bien, sans rien enregistrer.
    if (body.data.website !== '') return c.json({ ok: true }, 201);
    const { name, message, space, selection } = body.data;
    const receipt = await backend.public.requestQuote(slug.data, id.data, { name, email: body.data.email.toLowerCase(), message, space, selection });
    if (!receipt.ok) return refuse(c, receipt.reason);
    if (web) {
      for (const to of receipt.value.ownerEmails.slice(0, MAX_GUESTS_PER_PROJECT)) {
        await options.mailer.sendQuoteNotice({
          to,
          workshop: receipt.value.workshop,
          requesterName: name,
          itemName: receipt.value.item,
          link: `${web}/#/demandes`,
          idempotencyKey: `quote-notice/${receipt.value.id}/${to}`,
        });
      }
    }
    // Ni l'identifiant ni le jeton ne sont rendus : le demandeur reçoit son lien avec la réponse de l'atelier.
    return c.json({ ok: true }, 201);
  });

  app.get('/public/quotes/:token', async (c) => {
    const token = z.string().regex(/^[0-9a-zA-Z-]{16,120}$/).safeParse(c.req.param('token'));
    const quote = token.success ? await backend.public.quote(token.data) : null;
    return quote ? c.json(quote) : missing(c);
  });
}
