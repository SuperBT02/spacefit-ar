/**
 * Quel atelier cette adresse sert-elle ? (EF-42)
 *
 *   `atelier-rive.spacefit.app`  → le sous-domaine donne l'identifiant de l'atelier ;
 *   `meubles.atelier-rive.tn`    → un domaine propre : l'API dit quel atelier il sert ;
 *   `spacefit.app`, `localhost`… → la plateforme elle-même, aucun atelier.
 *
 * Fonction pure : le nom d'hôte et le domaine de la plateforme sont passés en arguments. Sans
 * domaine de plateforme réglé (`VITE_BASE_DOMAIN` vide), aucune adresse ne désigne un atelier.
 */
export type Tenant = { kind: 'subdomain'; slug: string } | { kind: 'custom'; hostname: string };

/** Sous-domaines de la plateforme, qui ne sont jamais des ateliers. */
const RESERVED = new Set(['www', 'app', 'api', 'admin', 'test', 'staging', 'mail', 'domaines']);
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
/** Hébergements techniques : une préproduction n'est pas le domaine d'un atelier. */
const PLATFORM_HOSTS = /(^|\.)(localhost|workers\.dev|pages\.dev|github\.io|vercel\.app)$|^\d{1,3}(\.\d{1,3}){3}$/;

export function resolveTenant(hostname: string, baseDomain: string | undefined): Tenant | null {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  const base = baseDomain?.trim().toLowerCase().replace(/^\.+|\.+$/g, '') ?? '';
  if (base === '' || host === '' || host === base) return null;
  if (host.endsWith(`.${base}`)) {
    const label = host.slice(0, -base.length - 1);
    // Un seul niveau : `a.b.spacefit.app` n'est l'adresse de personne.
    return SLUG.test(label) && !RESERVED.has(label) ? { kind: 'subdomain', slug: label } : null;
  }
  return PLATFORM_HOSTS.test(host) || !host.includes('.') ? null : { kind: 'custom', hostname: host };
}

/** Adresse publique de la vitrine d'un atelier : son sous-domaine s'il existe, sinon le chemin sur la plateforme. */
export function showcaseAddress(slug: string, baseDomain: string | undefined | null, origin: string): string {
  const base = baseDomain?.trim().toLowerCase() ?? '';
  return base === '' ? `${origin.replace(/\/+$/, '')}/#/v/${slug}` : `https://${slug}.${base}`;
}
