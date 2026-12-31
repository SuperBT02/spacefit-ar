import type { AdminOrganization, AiBudget, AiLimits, AssistantUsage, Render, RenderUsage, AuditLine, Creation, CreationSummary, GuideState, Organization, OrgLimits, OrgRole, OrgStatus, UsageRow } from '@spacefit/contracts';
import type { AdminData, AdminResult, AuthUser, Backend, CreationWrite, PublicData, UserData, WorkerData } from '../ports';
import { renderKey } from '../files';
import { memoryAssets, memoryWorker, stored as storedAsset, type AssetHost, type MemoryAsset } from './memoryAssets';
import { memoryProjects, type MemoryProject } from './memoryProjects';
import { brandOf, domainOf, memoryBranding, memoryPublic, memoryShowcase, type MemoryQuote, type MemoryShowcaseItem, type ShowcaseHost } from './memoryShowcase';

interface StoredOrganization {
  id: string;
  name: string;
  slug: string;
  status: OrgStatus;
  limits: OrgLimits;
  createdAt: string;
  members: Map<string, OrgRole>;
  /** Adresses invitées par l'administrateur, pas encore connectées. */
  invites: Map<string, OrgRole>;
  creations: Map<string, Creation>;
  domainAllowed?: boolean;
  domain?: { hostname: string; status: 'pending' | 'active'; requestedAt: string; activatedAt: string | null } | null;
  /** Connexions et ouvertures de l'AR déclarées, par utilisateur. */
  activity: { userId: string; kind: string }[];
}

const TEST_LIMITS: OrgLimits = { conversions: 50, storageBytes: 10 * 1024 ** 3, showcase: 10, projects: 30 };
const notFound = { ok: false, reason: 'not_found' } as const;

/**
 * Base en mémoire pour les tests de l'API. Elle applique les mêmes règles que la RLS :
 * toute lecture ou écriture hors d'une organisation dont l'utilisateur est membre échoue.
 * Elle compte aussi les accès refusés, pour vérifier que l'API ne s'en remet pas à elle.
 */
export class MemoryBackend implements Backend {
  readonly users = new Map<string, AuthUser>();
  readonly organizations = new Map<string, StoredOrganization>();
  readonly projects = new Map<string, MemoryProject>();
  readonly assets = new Map<string, MemoryAsset>();
  readonly jobs: AssetHost['jobs'] = new Map();
  readonly showcaseItems = new Map<string, MemoryShowcaseItem>();
  readonly quotes = new Map<string, MemoryQuote>();
  readonly showcaseViews = new Map<string, number>();
  /** Guide de première connexion : `atelier/utilisateur` → état. */
  readonly guides = new Map<string, GuideState>();
  readonly guestGuides = new Set<string>();
  /** Tâches de l'assistant, comme la table `ai_tasks`. */
  readonly aiTasks: { id: string; orgId: string; userId: string; key: string; secret: string; state: 'reserved' | 'confirmed' | 'released'; counted: boolean; follows: string | null; outcome: string | null; costUsd: number }[] = [];
  /** Rendus, comme la table `renders`. */
  readonly renderRows: { render: Render; orgId: string; key: string; secret: string | null; costUsd: number }[] = [];
  /** Rendus autorisés par atelier et par mois (20 dans la base). */
  renderLimit = 20;
  /** Demandes à l'assistant autorisées par atelier et par mois (50 dans la base). */
  assistantLimit = 50;
  /** Limites réglées par l'administrateur pour un atelier. */
  readonly aiLimits = new Map<string, AiLimits>();
  /** Plafond de dépense du mois, en dollars (50 dans la base). */
  aiCeilingUsd = 50;
  /** Conversions autorisées par organisation (50 dans la base). */
  conversionQuota = 50;
  /** Nombre de requêtes arrivées jusqu'à la base pour une organisation interdite. */
  deniedByDatabase = 0;
  private clock = Date.parse('2026-12-24T12:00:00Z');

  private aiBudget(): AiBudget {
    const spent = this.aiSpent();
    return {
      ceilingUsd: this.aiCeilingUsd,
      spentUsd: Math.round(spent * 100) / 100,
      paused: spent >= this.aiCeilingUsd,
      resumesAt: '2027-01-01T00:00:00+00:00',
      organizations: [...this.organizations.values()].map((organization) => {
        const tasks = this.aiTasks.filter((task) => task.orgId === organization.id);
        const limits = this.aiLimits.get(organization.id);
        return {
          id: organization.id,
          name: organization.name,
          status: organization.status,
          assistantLimit: limits?.assistant ?? this.assistantLimit,
          renderLimit: limits?.renders ?? 20,
          assistantUsed: tasks.filter((task) => task.counted && task.state !== 'released').length,
          failed: tasks.filter((task) => task.state === 'released').length,
          costUsd: Math.round(tasks.reduce((sum, task) => sum + task.costUsd, 0) * 100) / 100,
        };
      }),
    };
  }

  /** Versions qu'un client invité voit dans ce projet, ou `null` sans invitation valable. */
  private async shownVersions(token: string, user: AuthUser, projectId: string): Promise<string[] | null> {
    const project = await this.forUser(token, user).projects.guestProject(projectId);
    return project ? project.variants.map((variant) => variant.version.id) : null;
  }

  private aiSpent(): number {
    return this.aiTasks.reduce((sum, task) => sum + task.costUsd, 0) + this.renderRows.reduce((sum, row) => sum + row.costUsd, 0);
  }

  private renderUsage(orgId: string): RenderUsage {
    return {
      limit: this.aiLimits.get(orgId)?.renders ?? this.renderLimit,
      used: this.renderRows.filter((row) => row.orgId === orgId && (row.render.state === 'queued' || row.render.state === 'succeeded')).length,
      paused: this.aiSpent() >= this.aiCeilingUsd,
      resumesAt: '2027-01-01T00:00:00+00:00',
    };
  }

  /** Résultat d'un rendu, comme `render_report`. */
  reportRender: WorkerData['reportRender'] = async (renderId, secret, succeeded, result) => {
    const row = this.renderRows.find((candidate) => candidate.render.id === renderId);
    if (!row || row.secret === null || row.secret !== secret) return 'not_found';
    if (row.render.state !== 'queued') return 'duplicate';
    row.render.state = succeeded ? 'succeeded' : 'failed';
    row.render.error = succeeded ? '' : (result.reason ?? 'failed');
    row.render.sizeBytes = succeeded ? (result.outputBytes ?? null) : null;
    row.render.finishedAt = new Date(this.clock).toISOString();
    row.costUsd = result.costUsd;
    return 'ok';
  };

  private assistantUsage(orgId: string): AssistantUsage {
    const spent = this.aiSpent();
    return {
      limit: this.aiLimits.get(orgId)?.assistant ?? this.assistantLimit,
      used: this.aiTasks.filter((task) => task.orgId === orgId && task.counted && task.state !== 'released').length,
      paused: spent >= this.aiCeilingUsd,
      resumesAt: '2027-01-01T00:00:00+00:00',
    };
  }

  /** Avance l'horloge de la base (pour faire expirer une invitation). */
  advance(milliseconds: number): void {
    this.clock += milliseconds;
  }

  private assetHost(memberOrg: (orgId: string) => unknown, now: () => string): AssetHost {
    return { assets: this.assets, jobs: this.jobs, projects: this.projects, memberOrg, now, time: () => this.clock, quota: this.conversionQuota };
  }

  private showcaseHost(memberOrg: ShowcaseHost['memberOrg'], now: () => string): ShowcaseHost {
    return {
      items: this.showcaseItems,
      quotes: this.quotes,
      organizations: this.organizations,
      users: this.users,
      projects: this.projects,
      memberOrg,
      now,
      views: this.showcaseViews,
      storedAsset: (orgId, assetId) => {
        const stored = this.assets.get(assetId);
        return stored && stored.orgId === orgId && stored.asset.status === 'ready' ? storedAsset(stored) : null;
      },
    };
  }

  /** Lecture publique : aucune session. */
  get public(): PublicData {
    return memoryPublic(this.showcaseHost(() => null, () => new Date((this.clock += 1000)).toISOString()));
  }

  /** Résultat d'un job : aucune session, le secret du job fait foi. */
  get worker(): WorkerData {
    return { ...memoryWorker(this.assetHost(() => null, () => new Date((this.clock += 1000)).toISOString())), reportRender: this.reportRender };
  }

  addUser(token: string, user: AuthUser): void {
    this.users.set(token, user);
  }

  /** Administrateurs de la plateforme : jeton → session à une (`needs_second_factor`) ou deux preuves (`ok`). */
  readonly admins = new Map<string, 'needs_second_factor' | 'ok'>();
  readonly auditLog: AuditLine[] = [];
  readonly contentGrants = new Map<string, number>();

  /** Atelier actif dont `owner` est propriétaire, posé sans passer par l'administrateur (jeu d'essai). */
  seedOrganization(owner: AuthUser, name: string, slug: string): string {
    const id = crypto.randomUUID();
    this.organizations.set(id, {
      id,
      name,
      slug,
      status: 'active',
      limits: { ...TEST_LIMITS },
      createdAt: new Date(this.clock).toISOString(),
      members: new Map([[owner.id, 'owner']]),
      invites: new Map(),
      creations: new Map(),
      activity: [],
    });
    return id;
  }

  private audit(kind: AuditLine['kind'], organization: StoredOrganization | null, detail: string, reason = ''): void {
    this.auditLog.unshift({
      id: this.auditLog.length + 1,
      at: new Date((this.clock += 1000)).toISOString(),
      kind,
      orgId: organization?.id ?? null,
      orgName: organization?.name ?? null,
      detail,
      reason,
    });
  }

  private adminView(organization: StoredOrganization): AdminOrganization {
    const owner = [...organization.members].find(([, role]) => role === 'owner')?.[0];
    const ownerEmail = [...this.users.values()].find((user) => user.id === owner)?.email ?? [...organization.invites].find(([, role]) => role === 'owner')?.[0] ?? null;
    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      status: organization.status,
      createdAt: organization.createdAt,
      limits: organization.limits,
      ownerEmail,
      users: organization.members.size + organization.invites.size,
    };
  }

  /** Mêmes refus que la base : sans les deux preuves, chaque fonction répond « introuvable ». */
  private adminData(token: string): AdminData {
    const allowed = (): boolean => this.admins.get(token) === 'ok';
    const org = (orgId: string): StoredOrganization | null => (allowed() ? (this.organizations.get(orgId) ?? null) : null);
    const guard = <T>(run: () => AdminResult<T>): Promise<AdminResult<T>> => Promise.resolve(allowed() ? run() : notFound);
    const usageRow = (organization: StoredOrganization, userId: string | null): UsageRow => ({
      orgId: organization.id,
      orgName: organization.name,
      userId,
      email: userId === null ? null : ([...this.users.values()].find((user) => user.id === userId)?.email ?? null),
      role: userId === null ? null : (organization.members.get(userId) ?? null),
      conversions: 0,
      computeSeconds: 0,
      failedConversions: 0,
      storageBytes: [...this.assets.values()].filter((asset) => asset.orgId === organization.id).reduce((sum, asset) => sum + asset.asset.sizeBytes, 0),
      projects: [...this.projects.values()].filter((project) => project.orgId === organization.id).length,
      signIns: organization.activity.filter((entry) => entry.kind === 'sign_in' && (userId === null || entry.userId === userId)).length,
      arOpens: organization.activity.filter((entry) => entry.kind === 'ar_open' && (userId === null || entry.userId === userId)).length,
      showcaseViews: 0,
      quoteRequests: 0,
      conversionLimit: organization.limits.conversions,
    });
    const content = (organization: StoredOrganization, until: number) => ({
      until: new Date(until).toISOString(),
      creations: [...organization.creations.values()].map((creation) => ({ name: creation.name, updatedAt: creation.updatedAt })),
      projects: [...this.projects.values()]
        .filter((project) => project.orgId === organization.id)
        .map((project) => ({ title: project.detail.title, status: project.detail.status, updatedAt: project.detail.updatedAt })),
      assets: [],
    });
    return {
      status: async () => this.admins.get(token) ?? 'none',
      recordSignIn: () =>
        guard(() => {
          this.audit('sign_in', null, 'Connexion de l’administrateur, deux preuves validées.');
          return { ok: true, value: null };
        }),
      overview: () =>
        guard(() => {
          const all = [...this.organizations.values()];
          const count = (status: OrgStatus): number => all.filter((organization) => organization.status === status).length;
          return {
            ok: true,
            value: {
              organizations: { total: all.length, active: count('active'), pending: count('pending'), suspended: count('suspended') },
              users: new Set(all.flatMap((organization) => [...organization.members.keys()])).size,
              guests: 0,
              conversionsThisMonth: 0,
              failedThisMonth: 0,
              computeSecondsThisMonth: 0,
              storageBytes: 0,
              projects: this.projects.size,
              series: [],
            },
          };
        }),
      usage: () =>
        guard(() => {
          const all = [...this.organizations.values()];
          return {
            ok: true,
            value: {
              organizations: all.map((organization) => usageRow(organization, null)),
              users: all.flatMap((organization) => [...organization.members.keys()].map((userId) => usageRow(organization, userId))),
            },
          };
        }),
      organizations: () => guard(() => ({ ok: true, value: [...this.organizations.values()].map((organization) => this.adminView(organization)) })),
      organization: (orgId) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          const until = this.contentGrants.get(orgId);
          return {
            ok: true,
            value: {
              ...this.adminView(organization),
              usage: { conversions: 0, storageBytes: 0, projects: [...this.projects.values()].filter((project) => project.orgId === orgId).length },
              members: [
                ...[...organization.members].map(([userId, role]) => ({
                  email: [...this.users.values()].find((user) => user.id === userId)?.email ?? null,
                  role,
                  lastSeenAt: null,
                  pending: false,
                })),
                ...[...organization.invites].map(([email, role]) => ({ email, role, lastSeenAt: null, pending: true })),
              ],
              failedConversions: [],
              contentAccessUntil: until !== undefined && until > this.clock ? new Date(until).toISOString() : null,
            },
          };
        }),
      create: ({ name, slug, ownerEmail, activate, limits }) =>
        guard(() => {
          if ([...this.organizations.values()].some((organization) => organization.slug === slug)) return { ok: false, reason: 'slug_taken' };
          const id = crypto.randomUUID();
          const organization: StoredOrganization = {
            id,
            name,
            slug,
            status: activate ? 'active' : 'pending',
            limits,
            createdAt: new Date(this.clock).toISOString(),
            members: new Map(),
            invites: new Map([[ownerEmail, 'owner']]),
            creations: new Map(),
            activity: [],
          };
          this.organizations.set(id, organization);
          this.audit('account', organization, `Atelier créé, propriétaire : ${ownerEmail}`);
          return { ok: true, value: this.adminView(organization) };
        }),
      setStatus: (orgId, status, reason) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          if (status === 'suspended' && reason.trim().length < 5) return { ok: false, reason: 'invalid' };
          organization.status = status;
          this.audit('account', organization, status === 'active' ? 'Atelier activé.' : 'Atelier suspendu.', reason);
          return { ok: true, value: this.adminView(organization) };
        }),
      setLimits: (orgId, limits) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          organization.limits = limits;
          this.audit('limits', organization, 'Limites modifiées.');
          return { ok: true, value: this.adminView(organization) };
        }),
      aiBudget: () => guard(() => ({ ok: true, value: this.aiBudget() })),
      setAiLimits: (orgId, limits) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          this.aiLimits.set(orgId, limits);
          this.audit('limits', organization, 'Limites de l’assistant et des rendus modifiées.');
          return { ok: true, value: limits };
        }),
      setAiCeiling: (ceilingUsd, reason) =>
        guard(() => {
          this.aiCeilingUsd = ceilingUsd;
          this.audit('limits', null, 'Plafond de l’assistant et des rendus modifié.', reason);
          return { ok: true, value: this.aiBudget() };
        }),
      invite: (orgId, email, role) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          organization.invites.set(email, role);
          this.audit('account', organization, `Invitation envoyée à ${email}.`);
          return { ok: true, value: this.adminView(organization) };
        }),
      openContent: (orgId, reason) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          if (reason.trim().length < 5) return { ok: false, reason: 'invalid' };
          const until = this.clock + 30 * 60_000;
          this.contentGrants.set(orgId, until);
          this.audit('content_access', organization, 'Contenu ouvert en lecture seule pour 30 minutes.', reason);
          return { ok: true, value: content(organization, until) };
        }),
      content: (orgId) =>
        guard(() => {
          const organization = org(orgId);
          const until = this.contentGrants.get(orgId);
          if (!organization || until === undefined || until <= this.clock) return notFound;
          return { ok: true, value: content(organization, until) };
        }),
      domain: (orgId) =>
        guard(() => {
          const organization = org(orgId);
          return organization ? { ok: true, value: domainOf(organization) } : notFound;
        }),
      setDomainAllowed: (orgId, allowed) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization) return notFound;
          organization.domainAllowed = allowed;
          if (!allowed && organization.domain) organization.domain = { ...organization.domain, status: 'pending', activatedAt: null };
          this.audit('account', organization, allowed ? 'Domaine propre autorisé.' : 'Domaine propre retiré.');
          return { ok: true, value: domainOf(organization) };
        }),
      setDomainStatus: (orgId, status) =>
        guard(() => {
          const organization = org(orgId);
          if (!organization?.domain) return notFound;
          organization.domain = { ...organization.domain, status, activatedAt: status === 'active' ? new Date(this.clock).toISOString() : null };
          this.audit('account', organization, `${status === 'active' ? 'Domaine mis en service : ' : 'Domaine retiré du service : '}${organization.domain.hostname}`);
          return { ok: true, value: domainOf(organization) };
        }),
      log: (kind, limit) => guard(() => ({ ok: true, value: this.auditLog.filter((line) => kind === null || line.kind === kind).slice(0, limit) })),
    };
  }

  async authenticate(token: string): Promise<AuthUser | null> {
    return this.users.get(token) ?? null;
  }

  forUser(token: string, user: AuthUser): UserData {
    const memberOrg = (orgId: string): StoredOrganization | null => {
      const organization = this.organizations.get(orgId);
      // Comme `private.is_org_member` : un atelier en attente ou suspendu ne donne aucun droit.
      if (!organization?.members.has(user.id) || organization.status !== 'active') {
        this.deniedByDatabase += 1;
        return null;
      }
      return organization;
    };
    const now = (): string => new Date((this.clock += 1000)).toISOString();

    return {
      projects: memoryProjects(
        {
          projects: this.projects,
          memberOrg,
          now,
          guestGuides: this.guestGuides,
          guestOrg: (orgId) => {
            const organization = this.showcaseHost(memberOrg, now).organizations.get(orgId);
            return organization ? { name: organization.name, slug: organization.slug, brand: brandOf(organization) } : null;
          },
        },
        user,
      ),
      assets: memoryAssets(this.assetHost(memberOrg, now), user),

      admin: this.adminData(token),
      guide: {
        get: async (orgId) => (memberOrg(orgId) ? structuredClone(this.guides.get(`${orgId}/${user.id}`) ?? { seen: [], stopped: false }) : null),
        update: async (orgId, request) => {
          if (!memberOrg(orgId)) return null;
          const key = `${orgId}/${user.id}`;
          const state = this.guides.get(key) ?? { seen: [], stopped: false };
          if (request.action === 'seen' && !state.seen.includes(request.page)) state.seen.push(request.page);
          if (request.action === 'stop') state.stopped = true;
          if (request.action === 'restart') Object.assign(state, { seen: [], stopped: false });
          this.guides.set(key, state);
          return structuredClone(state);
        },
      },
      renders: {
        usage: async (orgId) => (memberOrg(orgId) ? this.renderUsage(orgId) : null),
        list: async (orgId) => (memberOrg(orgId) ? this.renderRows.filter((row) => row.orgId === orgId).map((row) => structuredClone(row.render)).reverse() : null),
        create: async (orgId, input) => {
          if (!memberOrg(orgId)) return { ok: false, reason: 'forbidden' };
          if (this.renderRows.some((row) => row.orgId === orgId && row.key === input.idempotencyKey)) return { ok: false, reason: 'duplicate' };
          const usage = this.renderUsage(orgId);
          if (usage.paused) return { ok: false, reason: 'paused' };
          if (usage.used >= usage.limit) return { ok: false, reason: 'quota_reached' };
          const id = crypto.randomUUID();
          const render: Render = { id, label: input.label, recipe: input.recipe, dimensions: input.dimensions, state: 'queued', error: '', sizeBytes: null, versionId: null, createdAt: now(), finishedAt: null };
          this.renderRows.push({ render, orgId, key: input.idempotencyKey, secret: null, costUsd: 0 });
          return { ok: true, render: structuredClone(render), inputKey: renderKey(orgId, id, 'model') };
        },
        start: async (renderId) => {
          const row = this.renderRows.find((candidate) => candidate.render.id === renderId);
          if (!row || !memberOrg(row.orgId)) return { ok: false, reason: 'not_found' };
          if (row.render.state !== 'queued' || row.secret !== null) return { ok: false, reason: 'not_ready' };
          row.secret = crypto.randomUUID() + crypto.randomUUID();
          return { ok: true, render: structuredClone(row.render), secret: row.secret, inputKey: renderKey(row.orgId, renderId, 'model'), outputKey: renderKey(row.orgId, renderId, 'image'), deadlineAt: new Date(this.clock + 20 * 60_000).toISOString() };
        },
        attach: async (renderId, versionId) => {
          const row = this.renderRows.find((candidate) => candidate.render.id === renderId);
          if (!row || !memberOrg(row.orgId)) return { ok: false, reason: 'not_found' };
          if (versionId !== null) {
            const version = [...this.projects.values()].filter((project) => project.orgId === row.orgId).flatMap((project) => [...project.documents.values()]).find((candidate) => candidate.id === versionId);
            if (!version) return { ok: false, reason: 'not_found' };
            if (row.render.state !== 'succeeded') return { ok: false, reason: 'not_ready' };
            const gap = Math.max(...(['width', 'depth', 'height'] as const).map((axis) => Math.abs(version.dimensions[axis] - row.render.dimensions[axis])));
            if (gap > 0.001) return { ok: false, reason: 'mismatch' };
          }
          row.render.versionId = versionId;
          return { ok: true, render: structuredClone(row.render) };
        },
        guestList: async (projectId) => {
          const shown = await this.shownVersions(token, user, projectId);
          if (!shown) return null;
          return this.renderRows
            .filter((row) => row.render.state === 'succeeded' && row.render.versionId !== null && shown.includes(row.render.versionId))
            .map(({ render }) => ({ id: render.id, versionId: render.versionId ?? '', recipe: render.recipe, dimensions: render.dimensions, sizeBytes: render.sizeBytes ?? 1, createdAt: render.createdAt }));
        },
        guestFile: async (projectId, renderId) => {
          const shown = await this.shownVersions(token, user, projectId);
          const row = this.renderRows.find((candidate) => candidate.render.id === renderId);
          if (!shown || !row || row.render.state !== 'succeeded' || row.render.versionId === null || !shown.includes(row.render.versionId)) return null;
          return { outputKey: renderKey(row.orgId, renderId, 'image'), sizeBytes: row.render.sizeBytes ?? 1 };
        },
        get: async (renderId) => {
          const row = this.renderRows.find((candidate) => candidate.render.id === renderId);
          if (!row || !memberOrg(row.orgId)) return null;
          return { render: structuredClone(row.render), orgId: row.orgId, inputKey: renderKey(row.orgId, renderId, 'model'), outputKey: renderKey(row.orgId, renderId, 'image') };
        },
      },
      assistant: {
        usage: async (orgId) => (memberOrg(orgId) ? this.assistantUsage(orgId) : null),
        reserve: async (orgId, key, followUp) => {
          if (!memberOrg(orgId)) return { ok: false, reason: 'forbidden' };
          if (this.aiTasks.some((task) => task.orgId === orgId && task.key === key)) return { ok: false, reason: 'duplicate' };
          const usage = this.assistantUsage(orgId);
          if (usage.paused) return { ok: false, reason: 'paused' };
          const question = this.aiTasks.find((task) => task.id === followUp && task.orgId === orgId && task.userId === user.id && task.state === 'confirmed' && task.outcome === 'clarify');
          const isAnswer = question !== undefined && !this.aiTasks.some((task) => task.follows === question.id);
          if (!isAnswer && usage.used >= usage.limit) return { ok: false, reason: 'quota_reached' };
          const task = { id: crypto.randomUUID(), orgId, userId: user.id, key, secret: crypto.randomUUID(), state: 'reserved' as const, counted: !isAnswer, follows: isAnswer ? question.id : null, outcome: null, costUsd: 0 };
          this.aiTasks.push(task);
          return { ok: true, task: task.id, secret: task.secret };
        },
        settle: async (id, secret, result) => {
          const task = this.aiTasks.find((candidate) => candidate.id === id && candidate.secret === secret);
          if (!task) throw new Error('task not found');
          if (task.state !== 'reserved') return;
          task.state = result.succeeded ? 'confirmed' : 'released';
          task.outcome = result.succeeded ? result.outcome : null;
          task.costUsd = result.costUsd;
        },
      },
      showcase: memoryShowcase(this.showcaseHost(memberOrg, now)),
      branding: memoryBranding(this.showcaseHost(memberOrg, now), user),

      listOrganizations: async (): Promise<Organization[]> =>
        [...this.organizations.values()].flatMap((organization) => {
          // Première connexion d'une adresse invitée : l'adhésion naît ici.
          const invited = user.email === null ? undefined : organization.invites.get(user.email.toLowerCase());
          if (invited && user.email) {
            organization.members.set(user.id, invited);
            organization.invites.delete(user.email.toLowerCase());
          }
          const role = organization.members.get(user.id);
          return role ? [{ id: organization.id, name: organization.name, slug: organization.slug, role, status: organization.status }] : [];
        }),

      recordActivity: async (orgId, kind): Promise<void> => {
        const organization = memberOrg(orgId);
        if (!organization) throw new Error('row-level security violation');
        organization.activity.push({ userId: user.id, kind });
      },

      contentAccessLog: async (orgId) => {
        const organization = memberOrg(orgId);
        if (!organization || organization.members.get(user.id) !== 'owner') return null;
        return this.auditLog
          .filter((line) => line.orgId === orgId && line.kind === 'content_access')
          .map((line) => ({ at: line.at, detail: line.detail, reason: line.reason }));
      },

      listCreations: async (orgId): Promise<CreationSummary[]> =>
        [...(memberOrg(orgId)?.creations.values() ?? [])].map((creation) => ({
          id: creation.id,
          name: creation.name,
          schemaVersion: creation.schemaVersion,
          revision: creation.revision,
          updatedAt: creation.updatedAt,
          deletedAt: creation.deletedAt,
        })),

      getCreation: async (orgId, id) => memberOrg(orgId)?.creations.get(id) ?? null,

      insertCreation: async (orgId, write: CreationWrite) => {
        const organization = memberOrg(orgId);
        if (!organization) throw new Error('row-level security violation');
        if (organization.creations.has(write.id)) return 'exists';
        const stamp = now();
        const creation: Creation = {
          id: write.id,
          name: write.name,
          schemaVersion: write.schemaVersion,
          revision: 1,
          updatedAt: stamp,
          deletedAt: write.deleted ? stamp : null,
          document: write.document,
        };
        organization.creations.set(write.id, creation);
        return creation;
      },

      updateCreation: async (orgId, write, baseRevision) => {
        const current = memberOrg(orgId)?.creations.get(write.id);
        if (!current || current.revision !== baseRevision) return null;
        const stamp = now();
        const creation: Creation = {
          ...current,
          name: write.name,
          schemaVersion: write.schemaVersion,
          revision: baseRevision + 1,
          updatedAt: stamp,
          deletedAt: write.deleted ? (current.deletedAt ?? stamp) : null,
          document: write.document,
        };
        this.organizations.get(orgId)?.creations.set(write.id, creation);
        return creation;
      },
    };
  }
}
