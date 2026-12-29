import {
  adminSetDomainRequestSchema,
  hostnameSchema,
  requestDomainRequestSchema,
  type DomainCheck,
  type WorkshopDomain,
  type WorkshopDomainResponse,
} from '@spacefit/contracts';
import type { Hono } from 'hono';
import { z } from 'zod';
import { fail, readJson, type Env } from './http';
import type { Backend } from './ports';

/** Lit la cible du CNAME d'un nom d'hôte. `null` : aucun enregistrement. Lève si le service ne répond pas. */
export type CnameResolver = (hostname: string) => Promise<string | null>;

export interface DomainOptions {
  /** Domaine de la plateforme sous lequel vivent les sous-domaines : `spacefit.app`. */
  baseDomain?: string;
  /** Cible du CNAME que chaque atelier crée : `domaines.spacefit.app`. */
  cnameTarget?: string;
  /** Remplaçable dans les tests. Par défaut : DNS sur HTTPS. */
  resolveCname?: CnameResolver;
}

const clean = (name: string): string => name.trim().toLowerCase().replace(/\.$/, '');

/** DNS sur HTTPS (réponse JSON), sans dépendance : le Worker n'a pas d'accès DNS direct. */
export const dohResolver: CnameResolver = async (hostname) => {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=CNAME`, { headers: { accept: 'application/dns-json' } });
  if (!response.ok) throw new Error(`dns: ${response.status}`);
  const body = z.object({ Answer: z.array(z.object({ type: z.number(), data: z.string() })).optional() }).parse(await response.json());
  const answer = body.Answer?.find((entry) => entry.type === 5);
  return answer ? clean(answer.data) : null;
};

/** Compare le DNS lu à l'instant avec la cible attendue. Ne décide rien : c'est une lecture. */
export async function checkDomain(hostname: string, target: string | undefined, resolve: CnameResolver): Promise<DomainCheck> {
  if (!target) return { status: 'not_configured', hostname, expected: null, found: null };
  const expected = clean(target);
  try {
    const found = await resolve(hostname);
    if (found === null) return { status: 'missing', hostname, expected, found: null };
    return { status: found === expected ? 'ok' : 'wrong', hostname, expected, found };
  } catch {
    return { status: 'unreachable', hostname, expected, found: null };
  }
}

/**
 * Adresse de l'atelier (EF-42). Le sous-domaine découle de l'identifiant de l'atelier et ne
 * dépend d'aucun réglage. Le domaine propre est demandé par le propriétaire, vérifié par une
 * lecture du DNS, et mis en service par l'administrateur.
 */
export function registerDomainRoutes(app: Hono<Env>, backend: Backend, options: DomainOptions): void {
  const resolve = options.resolveCname ?? dohResolver;
  const view = (domain: WorkshopDomain): WorkshopDomainResponse => ({ ...domain, baseDomain: options.baseDomain ?? null, cnameTarget: options.cnameTarget ?? null });
  const uuid = z.uuid();

  app.get('/v1/workshop/domain', async (c) => {
    const domain = await c.get('data').branding.domain(c.get('org').id);
    return domain ? c.json(view(domain)) : fail(c, 404, 'not_found', 'Introuvable.');
  });

  app.put('/v1/workshop/domain', async (c) => {
    const body = requestDomainRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Nom de domaine invalide : écrivez-le comme meubles.exemple.tn.');
    // Un atelier ne se déclare pas sous le domaine de la plateforme : ces noms-là sont les sous-domaines.
    const base = options.baseDomain ? clean(options.baseDomain) : null;
    if (body.data.hostname && base && (body.data.hostname === base || body.data.hostname.endsWith(`.${base}`))) {
      return fail(c, 400, 'invalid_request', 'Ce nom appartient à la plateforme : indiquez un domaine qui est à vous.');
    }
    const result = await c.get('data').branding.requestDomain(c.get('org').id, body.data.hostname);
    if (result === 'forbidden') return fail(c, 403, 'forbidden', 'Réservé au propriétaire de l’atelier.');
    if (result === 'not_allowed') return fail(c, 403, 'domain_not_allowed', 'Le domaine propre n’est pas encore ouvert pour votre atelier.');
    if (result === 'taken') return fail(c, 409, 'domain_taken', 'Ce nom de domaine est déjà utilisé par un autre atelier.');
    if (result === 'invalid') return fail(c, 400, 'invalid_request', 'Nom de domaine invalide.');
    return c.json(view(result));
  });

  app.post('/v1/workshop/domain/check', async (c) => {
    const domain = await c.get('data').branding.domain(c.get('org').id);
    if (!domain?.domain) return fail(c, 404, 'not_found', 'Aucun domaine demandé.');
    return c.json(await checkDomain(domain.domain.hostname, options.cnameTarget, resolve));
  });

  app.get('/v1/admin/organizations/:orgId/domain', async (c) => {
    const id = uuid.safeParse(c.req.param('orgId'));
    const domain = id.success ? await c.get('data').admin.domain(id.data) : null;
    if (!domain?.ok) return fail(c, 404, 'not_found', 'Introuvable.');
    const check = domain.value.domain ? await checkDomain(domain.value.domain.hostname, options.cnameTarget, resolve) : null;
    return c.json({ ...view(domain.value), check });
  });

  app.post('/v1/admin/organizations/:orgId/domain', async (c) => {
    const id = uuid.safeParse(c.req.param('orgId'));
    const body = adminSetDomainRequestSchema.safeParse(await readJson(c));
    if (!id.success) return fail(c, 404, 'not_found', 'Introuvable.');
    if (!body.success || (body.data.allowed === undefined && body.data.status === undefined)) return fail(c, 400, 'invalid_request', 'Requête invalide.');
    const admin = c.get('data').admin;
    let result = body.data.allowed === undefined ? null : await admin.setDomainAllowed(id.data, body.data.allowed);
    if (result && !result.ok) return fail(c, 404, 'not_found', 'Introuvable.');
    if (body.data.status !== undefined) result = await admin.setDomainStatus(id.data, body.data.status);
    return result?.ok ? c.json(view(result.value)) : fail(c, 404, 'not_found', 'Introuvable.');
  });

  // Quel atelier ce nom d'hôte sert-il ? Seulement un domaine en service ; sinon, rien.
  app.get('/public/hosts/:hostname', async (c) => {
    const hostname = hostnameSchema.safeParse(c.req.param('hostname'));
    const slug = hostname.success ? await backend.public.host(hostname.data) : null;
    return slug ? c.json({ slug }) : fail(c, 404, 'not_found', 'Introuvable.');
  });
}
