import {
  aiCeilingRequestSchema,
  aiLimitsSchema,
  adminCreateOrganizationRequestSchema,
  adminInviteRequestSchema,
  adminReasonRequestSchema,
  adminSetStatusRequestSchema,
  auditKindSchema,
  DEFAULT_ORG_LIMITS,
  orgLimitsSchema,
  usagePeriodSchema,
  type AdminCreateOrganizationResponse,
  type AdminUsageResponse,
  type UsagePeriod,
} from '@spacefit/contracts';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { fail, readJson, type Env } from './http';
import type { Mailer, MailOutcome } from './mailer';
import type { AdminFailure, AdminResult } from './ports';

const uuid = z.uuid();
const DAY = 86_400_000;

/**
 * Bornes d'une période qui contient `today` (UTC) : le jour, la semaine du lundi au dimanche,
 * ou le mois. `offset` recule d'autant de périodes.
 */
export function periodBounds(period: UsagePeriod, today: Date, offset = 0): { from: string; to: string } {
  const day = (date: Date): string => date.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  if (period === 'day') {
    const at = new Date(start.getTime() - offset * DAY);
    return { from: day(at), to: day(at) };
  }
  if (period === 'week') {
    const monday = new Date(start.getTime() - ((start.getUTCDay() + 6) % 7) * DAY - offset * 7 * DAY);
    return { from: day(monday), to: day(new Date(monday.getTime() + 6 * DAY)) };
  }
  const first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - offset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return { from: day(first), to: day(last) };
}

const FAILURE_RESPONSES: Record<AdminFailure, [404 | 409 | 400, 'not_found' | 'slug_taken' | 'invalid_request', string]> = {
  // Même réponse pour « pas administrateur » et « atelier inconnu » : on ne révèle pas l'existence de l'espace admin.
  not_found: [404, 'not_found', 'Introuvable.'],
  slug_taken: [409, 'slug_taken', 'Cette adresse de vitrine est déjà utilisée.'],
  invalid: [400, 'invalid_request', 'Requête invalide.'],
};

function answer<T>(c: Context, result: AdminResult<T>, status: 200 | 201 = 200): Response {
  if (result.ok) return c.json(result.value as object, status);
  const [code, error, message] = FAILURE_RESPONSES[result.reason];
  return fail(c, code, error, message);
}

export interface AdminOptions {
  mailer: Mailer;
  webUrl: string | undefined;
  /** Horloge, remplaçable dans les tests. */
  now?: () => Date;
}

/**
 * Espace admin de la plateforme. L'API ne décide pas qui est administrateur : chaque route
 * appelle une fonction de la base avec la session de l'appelant, et la base refuse tout compte
 * qui n'est pas inscrit dans `platform_admins` ou dont la session n'a pas ses deux preuves.
 */
export function registerAdminRoutes(app: Hono<Env>, options: AdminOptions): void {
  const now = options.now ?? ((): Date => new Date());
  const admin = (c: Context<Env>) => c.get('data').admin;
  const orgId = (c: Context<Env>): string | null => {
    const id = uuid.safeParse(c.req.param('orgId'));
    return id.success ? id.data : null;
  };
  const missing = (c: Context): Response => fail(c, 404, 'not_found', 'Introuvable.');

  async function invite(to: string, workshop: string, key: string): Promise<MailOutcome> {
    if (!options.webUrl) return 'skipped';
    return options.mailer.sendWorkshopReady({
      to,
      workshop,
      link: `${options.webUrl.replace(/\/+$/, '')}/#/connexion?e=${encodeURIComponent(to)}`,
      idempotencyKey: key,
    });
  }

  app.post('/v1/admin/session', async (c) => answer(c, await admin(c).recordSignIn()));

  app.get('/v1/admin/overview', async (c) => answer(c, await admin(c).overview(30)));

  app.get('/v1/admin/usage', async (c) => {
    const period = usagePeriodSchema.safeParse(c.req.query('period') ?? 'month');
    const offset = z.coerce.number().int().min(0).max(120).safeParse(c.req.query('offset') ?? '0');
    if (!period.success || !offset.success) return fail(c, 400, 'invalid_request', 'Période invalide.');
    const bounds = periodBounds(period.data, now(), offset.data);
    const usage = await admin(c).usage(bounds.from, bounds.to);
    if (!usage.ok) return answer(c, usage);
    // Du plus gros consommateur au plus petit : conversions, puis calcul, puis stockage.
    const order = <T extends { conversions: number; computeSeconds: number; storageBytes: number }>(rows: T[]): T[] =>
      [...rows].sort((a, b) => b.conversions - a.conversions || b.computeSeconds - a.computeSeconds || b.storageBytes - a.storageBytes);
    return c.json({
      period: period.data,
      ...bounds,
      organizations: order(usage.value.organizations),
      users: order(usage.value.users),
    } satisfies AdminUsageResponse);
  });

  app.get('/v1/admin/organizations', async (c) => {
    const list = await admin(c).organizations();
    return list.ok ? c.json({ organizations: list.value }) : answer(c, list);
  });

  app.post('/v1/admin/organizations', async (c) => {
    const body = adminCreateOrganizationRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom, adresse de vitrine ou e-mail invalide.');
    const { limits, ...rest } = body.data;
    const created = await admin(c).create({ ...rest, ownerEmail: rest.ownerEmail.toLowerCase(), limits: limits ?? DEFAULT_ORG_LIMITS });
    if (!created.ok) return answer(c, created);
    const mail = body.data.activate ? await invite(rest.ownerEmail.toLowerCase(), created.value.name, `workshop-ready:${created.value.id}`) : 'skipped';
    return c.json({ organization: created.value, mail } satisfies AdminCreateOrganizationResponse, 201);
  });

  app.get('/v1/admin/organizations/:orgId', async (c) => {
    const id = orgId(c);
    return id ? answer(c, await admin(c).organization(id)) : missing(c);
  });

  app.post('/v1/admin/organizations/:orgId/status', async (c) => {
    const id = orgId(c);
    const body = adminSetStatusRequestSchema.safeParse(await readJson(c));
    if (!id) return missing(c);
    if (!body.success) return fail(c, 400, 'invalid_request', 'État invalide.');
    if (body.data.status === 'suspended' && body.data.reason.length < 5) return fail(c, 400, 'reason_required', 'Indiquez le motif de la suspension.');
    const before = body.data.status === 'active' ? await admin(c).organization(id) : null;
    const updated = await admin(c).setStatus(id, body.data.status, body.data.reason);
    if (!updated.ok) return answer(c, updated);
    // Première activation : le propriétaire reçoit « Votre atelier est prêt ».
    const mail =
      before?.ok && before.value.status === 'pending' && updated.value.ownerEmail
        ? await invite(updated.value.ownerEmail, updated.value.name, `workshop-ready:${id}`)
        : 'skipped';
    return c.json({ organization: updated.value, mail } satisfies AdminCreateOrganizationResponse);
  });

  app.put('/v1/admin/organizations/:orgId/limits', async (c) => {
    const id = orgId(c);
    const body = orgLimitsSchema.safeParse(await readJson(c));
    if (!id) return missing(c);
    if (!body.success) return fail(c, 400, 'invalid_request', 'Limites invalides.');
    return answer(c, await admin(c).setLimits(id, body.data));
  });

  /* ── Assistant et rendus : coût réel, limites, plafond du mois ──────────────────────── */

  app.get('/v1/admin/ai', async (c) => answer(c, await admin(c).aiBudget()));

  app.put('/v1/admin/ai/ceiling', async (c) => {
    const body = aiCeilingRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'reason_required', 'Indiquez le plafond et le motif du changement.');
    return answer(c, await admin(c).setAiCeiling(body.data.ceilingUsd, body.data.reason));
  });

  app.put('/v1/admin/organizations/:orgId/ai-limits', async (c) => {
    const id = orgId(c);
    const body = aiLimitsSchema.safeParse(await readJson(c));
    if (!id) return missing(c);
    if (!body.success) return fail(c, 400, 'invalid_request', 'Limites invalides.');
    return answer(c, await admin(c).setAiLimits(id, body.data));
  });

  app.post('/v1/admin/organizations/:orgId/invites', async (c) => {
    const id = orgId(c);
    const body = adminInviteRequestSchema.safeParse(await readJson(c));
    if (!id) return missing(c);
    if (!body.success) return fail(c, 400, 'invalid_request', 'E-mail invalide.');
    const email = body.data.email.toLowerCase();
    const invited = await admin(c).invite(id, email, body.data.role);
    if (!invited.ok) return answer(c, invited);
    const mail = invited.value.status === 'active' ? await invite(email, invited.value.name, `workshop-invite:${id}:${email}:${now().toISOString().slice(0, 10)}`) : 'skipped';
    return c.json({ organization: invited.value, mail } satisfies AdminCreateOrganizationResponse);
  });

  app.post('/v1/admin/organizations/:orgId/content', async (c) => {
    const id = orgId(c);
    const body = adminReasonRequestSchema.safeParse(await readJson(c));
    if (!id) return missing(c);
    if (!body.success) return fail(c, 400, 'reason_required', 'Indiquez pourquoi vous ouvrez le contenu de cet atelier.');
    return answer(c, await admin(c).openContent(id, body.data.reason));
  });

  app.get('/v1/admin/organizations/:orgId/content', async (c) => {
    const id = orgId(c);
    return id ? answer(c, await admin(c).content(id)) : missing(c);
  });

  app.get('/v1/admin/log', async (c) => {
    const raw = c.req.query('kind');
    const kind = raw === undefined || raw === '' ? null : auditKindSchema.safeParse(raw);
    if (kind !== null && !kind.success) return fail(c, 400, 'invalid_request', 'Filtre invalide.');
    const lines = await admin(c).log(kind === null ? null : kind.data, 200);
    return lines.ok ? c.json({ lines: lines.value }) : answer(c, lines);
  });
}
