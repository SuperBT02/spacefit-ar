import type { Creation, CreationSummary, Organization, OrgRole } from '@spacefit/contracts';
import type { AuthUser, Backend, CreateOrganizationResult, CreationWrite, UserData, WorkerData } from '../ports';
import { memoryAssets, memoryWorker, type AssetHost, type MemoryAsset } from './memoryAssets';
import { memoryProjects, type MemoryProject } from './memoryProjects';

interface StoredOrganization {
  id: string;
  name: string;
  slug: string;
  members: Map<string, OrgRole>;
  creations: Map<string, Creation>;
}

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
  /** Conversions autorisées par organisation (50 dans la base). */
  conversionQuota = 50;
  /** Nombre de requêtes arrivées jusqu'à la base pour une organisation interdite. */
  deniedByDatabase = 0;
  private clock = Date.parse('2026-12-24T12:00:00Z');

  /** Avance l'horloge de la base (pour faire expirer une invitation). */
  advance(milliseconds: number): void {
    this.clock += milliseconds;
  }

  private assetHost(memberOrg: (orgId: string) => unknown, now: () => string): AssetHost {
    return { assets: this.assets, jobs: this.jobs, projects: this.projects, memberOrg, now, time: () => this.clock, quota: this.conversionQuota };
  }

  /** Résultat d'un job : aucune session, le secret du job fait foi. */
  get worker(): WorkerData {
    return memoryWorker(this.assetHost(() => null, () => new Date((this.clock += 1000)).toISOString()));
  }

  addUser(token: string, user: AuthUser): void {
    this.users.set(token, user);
  }

  async authenticate(token: string): Promise<AuthUser | null> {
    return this.users.get(token) ?? null;
  }

  forUser(_token: string, user: AuthUser): UserData {
    const memberOrg = (orgId: string): StoredOrganization | null => {
      const organization = this.organizations.get(orgId);
      if (!organization?.members.has(user.id)) {
        this.deniedByDatabase += 1;
        return null;
      }
      return organization;
    };
    const now = (): string => new Date((this.clock += 1000)).toISOString();

    return {
      projects: memoryProjects({ projects: this.projects, memberOrg, now }, user),
      assets: memoryAssets(this.assetHost(memberOrg, now), user),

      listOrganizations: async (): Promise<Organization[]> =>
        [...this.organizations.values()].flatMap((organization) => {
          const role = organization.members.get(user.id);
          return role ? [{ id: organization.id, name: organization.name, slug: organization.slug, role }] : [];
        }),

      createOrganization: async ({ name, slug }): Promise<CreateOrganizationResult> => {
        if ([...this.organizations.values()].some((organization) => organization.slug === slug)) {
          return { ok: false, reason: 'slug_taken' };
        }
        const owned = [...this.organizations.values()].filter((organization) => organization.members.get(user.id) === 'owner');
        if (owned.length >= 5) return { ok: false, reason: 'limit_reached' };
        const id = crypto.randomUUID();
        this.organizations.set(id, { id, name, slug, members: new Map([[user.id, 'owner']]), creations: new Map() });
        return { ok: true, organization: { id, name, slug, role: 'owner' } };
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
