import type { Brand, WorkshopDomain, WorkshopMaterial, Creation, LogoFormat, MaterialOptions, OrgStatus, PublicShowcaseItem, Quote, ShowcaseItem } from '@spacefit/contracts';
import type { AuthUser, BrandingData, PublicData, ShowcaseData, ShowcaseResult, StoredAsset } from '../ports';

export interface MemoryShowcaseItem {
  orgId: string;
  item: ShowcaseItem;
  document: Record<string, unknown>;
  schemaVersion: number;
}

export interface MemoryQuote {
  orgId: string;
  quote: Quote;
  token: string;
}

interface Org {
  id: string;
  name: string;
  slug: string;
  status: OrgStatus;
  limits: { showcase: number };
  creations: Map<string, Creation>;
  members: Map<string, string>;
  brand?: { primary: string | null; accent: string | null; logo: { format: LogoFormat; version: number } | null };
  domainAllowed?: boolean;
  palette?: WorkshopMaterial[];
  domain?: { hostname: string; status: 'pending' | 'active'; requestedAt: string; activatedAt: string | null } | null;
}

export const domainOf = (organization: Org): WorkshopDomain => ({ slug: organization.slug, allowed: organization.domainAllowed ?? false, domain: organization.domain ?? null });

export const brandOf = (organization: Pick<Org, 'brand'>): Brand => ({
  primary: organization.brand?.primary ?? null,
  accent: organization.brand?.accent ?? null,
  logoVersion: organization.brand?.logo ? String(organization.brand.logo.version) : null,
});
const logoKey = (organization: Org, format: LogoFormat): string => `org/${organization.id}/brand/logo.${format}`;

export interface ShowcaseHost {
  items: Map<string, MemoryShowcaseItem>;
  quotes: Map<string, MemoryQuote>;
  organizations: Map<string, Org>;
  users: Map<string, AuthUser>;
  projects: Map<string, { orgId: string }>;
  /** Organisation dont l'appelant est membre actif, ou `null`. */
  memberOrg(orgId: string): Org | null;
  now(): string;
  /** Vues de vitrine comptées par atelier. */
  views: Map<string, number>;
  /** Modèle converti d'un fichier importé, s'il existe dans cet atelier. */
  storedAsset(orgId: string, assetId: string): StoredAsset | null;
}

const notFound = { ok: false, reason: 'not_found' } as const;
const ok = <T>(value: T): ShowcaseResult<T> => ({ ok: true, value });
let secrets = 0;
const newToken = (): string => `token-${(secrets += 1)}-${crypto.randomUUID()}`;

const publicItem = (stored: MemoryShowcaseItem): PublicShowcaseItem => ({
  id: stored.item.id,
  name: stored.item.name,
  description: stored.item.description,
  dimensions: stored.item.showDimensions ? stored.item.dimensions : null,
  materialOptions: stored.item.materialOptions,
  acceptQuotes: stored.item.acceptQuotes,
  publishedAt: stored.item.publishedAt ?? '',
  schemaVersion: stored.schemaVersion,
  document: stored.document,
});

function assetIds(document: Record<string, unknown>): string[] {
  const nodes = (document.nodes ?? {}) as Record<string, { kind?: string; assetId?: string }>;
  return Object.values(nodes).flatMap((node) => (node.kind === 'asset' && node.assetId ? [node.assetId] : []));
}

/** Vitrine de l'atelier : mêmes règles que les fonctions de la base. */
export function memoryShowcase(host: ShowcaseHost): ShowcaseData {
  const memberItem = (itemId: string): MemoryShowcaseItem | null => {
    const stored = host.items.get(itemId);
    return stored && host.memberOrg(stored.orgId) ? stored : null;
  };
  const memberQuote = (quoteId: string): MemoryQuote | null => {
    const stored = host.quotes.get(quoteId);
    return stored && host.memberOrg(stored.orgId) ? stored : null;
  };
  const withCount = (stored: MemoryShowcaseItem): ShowcaseItem => ({
    ...stored.item,
    newQuotes: [...host.quotes.values()].filter((entry) => entry.quote.itemId === stored.item.id && entry.quote.status === 'new').length,
  });

  return {
    list: async (orgId) => {
      const organization = host.memberOrg(orgId);
      if (!organization) return null;
      return {
        limit: organization.limits.showcase,
        slug: organization.slug,
        items: [...host.items.values()].filter((stored) => stored.orgId === orgId).map(withCount),
      };
    },
    publish: async (orgId, publication) => {
      const organization = host.memberOrg(orgId);
      if (!organization) return notFound;
      const creation = organization.creations.get(publication.creationId);
      if (!creation || creation.deletedAt !== null) return { ok: false, reason: 'creation_missing' };
      if (creation.revision !== publication.expectedRevision) return { ok: false, reason: 'stale' };
      const existing = [...host.items.values()].find((stored) => stored.orgId === orgId && stored.item.creationId === publication.creationId);
      const published = [...host.items.values()].filter((stored) => stored.orgId === orgId && stored.item.publishedAt !== null).length;
      if ((!existing || existing.item.publishedAt === null) && published >= organization.limits.showcase) return { ok: false, reason: 'limit_reached' };
      // Comme la base : la première option est la matière du meuble, les autres viennent de la palette.
      const palette = organization.palette ?? [];
      const outside = Object.values(publication.materialOptions).some((part) => part.options.slice(1).some((ref) => !palette.some((entry) => entry.material === ref.material)));
      if (palette.length > 0 && outside) return { ok: false, reason: 'outside_palette' };
      const stamp = host.now();
      const stored: MemoryShowcaseItem = {
        orgId,
        document: creation.document,
        schemaVersion: creation.schemaVersion,
        item: {
          id: existing?.item.id ?? crypto.randomUUID(),
          creationId: publication.creationId,
          name: publication.name,
          description: publication.description,
          dimensions: publication.dimensions,
          materialOptions: publication.materialOptions,
          showDimensions: publication.showDimensions,
          acceptQuotes: publication.acceptQuotes,
          publishedAt: existing?.item.publishedAt ?? stamp,
          creationRevision: creation.revision,
          updatedAt: stamp,
          newQuotes: 0,
        },
      };
      host.items.set(stored.item.id, stored);
      return ok(withCount(stored));
    },
    materials: async (orgId) => host.memberOrg(orgId)?.palette ?? (host.memberOrg(orgId) ? [] : null),
    setMaterials: async (orgId, materials) => {
      const organization = host.memberOrg(orgId);
      if (!organization) return notFound;
      if (new Set(materials.map((entry) => entry.material)).size !== materials.length) return { ok: false, reason: 'invalid' };
      organization.palette = materials.map((entry) => ({ ...entry }));
      return ok(organization.palette);
    },
    unpublish: async (itemId) => {
      const stored = memberItem(itemId);
      if (!stored) return notFound;
      stored.item = { ...stored.item, publishedAt: null, updatedAt: host.now() };
      return ok(withCount(stored));
    },
    quotes: async (orgId) =>
      host.memberOrg(orgId) === null
        ? null
        : [...host.quotes.values()]
            .filter((stored) => stored.orgId === orgId)
            .map((stored) => stored.quote)
            .reverse(),
    reply: async (quoteId, reply) => {
      const stored = memberQuote(quoteId);
      if (!stored) return notFound;
      if (reply.message.trim().length === 0) return { ok: false, reason: 'invalid' };
      stored.token = newToken();
      stored.quote = { ...stored.quote, status: 'answered', reply: { ...reply, repliedAt: host.now() } };
      return ok({ quote: stored.quote, token: stored.token, workshop: host.organizations.get(stored.orgId)?.name ?? '' });
    },
    updateQuote: async (quoteId, change) => {
      const stored = memberQuote(quoteId);
      if (!stored) return notFound;
      if (change.projectId !== null && host.projects.get(change.projectId)?.orgId !== stored.orgId) return notFound;
      stored.quote = { ...stored.quote, status: change.archive ? 'archived' : stored.quote.status, projectId: change.projectId ?? stored.quote.projectId };
      return ok(stored.quote);
    },
  };
}

/** Lecture publique : aucune session, seulement ce qui est publié par un atelier actif. */
export function memoryPublic(host: ShowcaseHost): PublicData {
  const activeOrg = (slug: string): Org | null => [...host.organizations.values()].find((organization) => organization.slug === slug.toLowerCase() && organization.status === 'active') ?? null;
  const publishedItem = (organization: Org, itemId: string): MemoryShowcaseItem | null => {
    const stored = host.items.get(itemId);
    return stored && stored.orgId === organization.id && stored.item.publishedAt !== null ? stored : null;
  };
  const resolve = (options: MaterialOptions, selection: Record<string, number>): Quote['materialSelection'] | null => {
    const resolved: Quote['materialSelection'] = {};
    for (const [part, index] of Object.entries(selection)) {
      const option = options[part]?.options[index];
      if (!option) return null;
      resolved[part] = option;
    }
    return resolved;
  };

  return {
    showcase: async (slug) => {
      const organization = activeOrg(slug);
      if (!organization) return null;
      return {
        slug: organization.slug,
        name: organization.name,
        brand: brandOf(organization),
        items: [...host.items.values()].filter((stored) => stored.orgId === organization.id && stored.item.publishedAt !== null).map(publicItem),
      };
    },
    item: async (slug, itemId) => {
      const organization = activeOrg(slug);
      const stored = organization ? publishedItem(organization, itemId) : null;
      if (!organization || !stored) return null;
      host.views.set(organization.id, (host.views.get(organization.id) ?? 0) + 1);
      return { slug: organization.slug, workshop: organization.name, brand: brandOf(organization), item: publicItem(stored) };
    },
    asset: async (slug, itemId, assetId) => {
      const organization = activeOrg(slug);
      const stored = organization ? publishedItem(organization, itemId) : null;
      if (!organization || !stored || !assetIds(stored.document).includes(assetId)) return null;
      return host.storedAsset(organization.id, assetId);
    },
    requestQuote: async (slug, itemId, input) => {
      const organization = activeOrg(slug);
      const stored = organization ? publishedItem(organization, itemId) : null;
      if (!organization || !stored || !stored.item.acceptQuotes) return notFound;
      const email = input.email.toLowerCase();
      if ([...host.quotes.values()].filter((entry) => entry.orgId === organization.id && entry.quote.email === email).length >= 5) return { ok: false, reason: 'too_many' };
      const materialSelection = resolve(stored.item.materialOptions, input.selection);
      if (!materialSelection) return { ok: false, reason: 'invalid' };
      const id = crypto.randomUUID();
      const token = newToken();
      host.quotes.set(id, {
        orgId: organization.id,
        token,
        quote: {
          id,
          itemId,
          itemName: stored.item.name,
          itemDimensions: stored.item.dimensions,
          creationId: stored.item.creationId,
          name: input.name,
          email,
          message: input.message,
          space: input.space,
          materialSelection,
          status: 'new',
          createdAt: host.now(),
          reply: null,
          projectId: null,
        },
      });
      const ownerEmails = [...organization.members]
        .filter(([, role]) => role === 'owner')
        .flatMap(([userId]) => [...host.users.values()].filter((user) => user.id === userId && user.email).map((user) => user.email ?? ''));
      return ok({ id, token, workshop: organization.name, item: stored.item.name, ownerEmails });
    },
    quote: async (token) => {
      const stored = [...host.quotes.values()].find((entry) => entry.token === token);
      const organization = stored ? host.organizations.get(stored.orgId) : undefined;
      if (!stored || organization?.status !== 'active') return null;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- l'adresse et la création ne sortent pas par le lien public
      const { email, creationId, ...rest } = stored.quote;
      return { ...rest, slug: organization.slug, workshop: organization.name, brand: brandOf(organization) };
    },
    host: async (hostname) =>
      [...host.organizations.values()].find((organization) => organization.status === 'active' && organization.domainAllowed && organization.domain?.status === 'active' && organization.domain.hostname === hostname.toLowerCase())?.slug ?? null,
    logo: async (slug) => {
      const organization = activeOrg(slug);
      const logo = organization?.brand?.logo;
      return organization && logo ? { key: logoKey(organization, logo.format), format: logo.format } : null;
    },
  };
}

/** Marque : lecture par un membre, écriture par le propriétaire. */
export function memoryBranding(host: ShowcaseHost, user: AuthUser): BrandingData {
  const owned = (orgId: string): Org | null => {
    const organization = host.memberOrg(orgId);
    return organization && organization.members.get(user.id) === 'owner' ? organization : null;
  };
  return {
    get: async (orgId) => {
      const organization = host.memberOrg(orgId);
      return organization ? { ...brandOf(organization), name: organization.name, slug: organization.slug } : null;
    },
    set: async (orgId, primary, accent) => {
      const organization = owned(orgId);
      if (!organization) return null;
      if ([primary, accent].some((color) => color !== null && !/^#[0-9a-f]{6}$/.test(color))) return 'invalid';
      organization.brand = { primary, accent, logo: organization.brand?.logo ?? null };
      return brandOf(organization);
    },
    setLogo: async (orgId, format) => {
      const organization = owned(orgId);
      if (!organization) return null;
      const version = (organization.brand?.logo?.version ?? 0) + 1;
      organization.brand = { primary: organization.brand?.primary ?? null, accent: organization.brand?.accent ?? null, logo: format ? { format, version } : null };
      return { brand: brandOf(organization), key: format ? logoKey(organization, format) : null };
    },
    domain: async (orgId) => {
      const organization = host.memberOrg(orgId);
      return organization ? domainOf(organization) : null;
    },
    requestDomain: async (orgId, hostname) => {
      const organization = owned(orgId);
      if (!organization) return 'forbidden';
      if (hostname === null) {
        organization.domain = null;
        return domainOf(organization);
      }
      if (!organization.domainAllowed) return 'not_allowed';
      if ([...host.organizations.values()].some((other) => other.id !== organization.id && other.domain?.hostname === hostname)) return 'taken';
      if (organization.domain?.hostname !== hostname) organization.domain = { hostname, status: 'pending', requestedAt: host.now(), activatedAt: null };
      return domainOf(organization);
    },
  };
}
