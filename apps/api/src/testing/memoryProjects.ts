import type { Approval, Creation, GuestProject, ProjectComment, ProjectDetail, Version, VersionSummary } from '@spacefit/contracts';
import type { AuthUser, ProjectData, ProjectFailure, ProjectResult } from '../ports';

export interface MemoryProject {
  orgId: string;
  orgName: string;
  detail: ProjectDetail;
  documents: Map<string, Version>;
}

interface Host {
  projects: Map<string, MemoryProject>;
  /** Ce qu'un client invité voit de l'atelier : son nom, son adresse et sa marque. */
  guestOrg(orgId: string): GuestProject['organization'] | null;
  /** Organisation dont l'utilisateur est membre, sinon `null` (comme la RLS). */
  memberOrg(orgId: string): { name: string; creations: Map<string, Creation>; limits?: { projects: number } } | null;
  now(): string;
  /** Cartes d'accueil déjà vues : `projet/adresse`. */
  guestGuides: Set<string>;
}

const no = (reason: ProjectFailure): { ok: false; reason: ProjectFailure } => ({ ok: false, reason });
const yes = <T>(value: T): ProjectResult<T> => ({ ok: true, value });
const THIRTY_DAYS = 30 * 24 * 3600 * 1000;

/**
 * Projets en mémoire pour les tests de l'API. Reprend les règles de la migration des projets :
 * appartenance, versions figées, invitation du client, enchaînement jusqu'à la fabrication.
 * La référence reste la base (tests pgTAP et tests d'intégration).
 */
export function memoryProjects(host: Host, user: AuthUser): ProjectData {
  const owned = (projectId: string): MemoryProject | null => {
    const project = host.projects.get(projectId);
    return project && host.memberOrg(project.orgId) ? project : null;
  };
  const invited = (projectId: string): MemoryProject | null => {
    const project = host.projects.get(projectId);
    const email = user.email?.toLowerCase();
    const guest = project?.detail.guests.find((candidate) => candidate.email === email);
    if (!project || !guest || guest.revokedAt !== null || Date.parse(guest.expiresAt) <= Date.parse(host.now())) return null;
    return project;
  };
  const versions = (project: MemoryProject): VersionSummary[] => project.detail.variants.flatMap((variant) => variant.versions);
  const touch = (project: MemoryProject): void => {
    project.detail.updatedAt = host.now();
  };
  const comment = (project: MemoryProject, author: 'member' | 'guest', authorName: string, versionId: string | null, body: string): ProjectResult<ProjectComment> => {
    if (versionId !== null && !versions(project).some((version) => version.id === versionId)) return no('not_found');
    const created: ProjectComment = { id: crypto.randomUUID(), versionId, author, authorName, body, createdAt: host.now() };
    project.detail.comments.push(created);
    return yes(created);
  };

  return {
    list: async (orgId) =>
      host.memberOrg(orgId) === null
        ? []
        : [...host.projects.values()]
            .filter((project) => project.orgId === orgId)
            .map(({ detail }) => ({
              id: detail.id,
              title: detail.title,
              clientName: detail.clientName,
              status: detail.status,
              space: detail.space,
              door: detail.door,
              approvedVersionId: detail.approvedVersionId,
              productionStartedAt: detail.productionStartedAt,
              createdAt: detail.createdAt,
              updatedAt: detail.updatedAt,
              variantCount: detail.variants.length,
              coverCreationId: detail.variants[0]?.creationId ?? null,
            })),

    get: async (orgId, projectId) => {
      const project = owned(projectId);
      return project && project.orgId === orgId ? structuredClone(project.detail) : null;
    },

    create: async (orgId, input) => {
      const organization = host.memberOrg(orgId);
      if (!organization) throw new Error('row-level security: insert refused');
      const active = [...host.projects.values()].filter((project) => project.orgId === orgId && project.detail.status !== 'in_production').length;
      if (organization.limits && active >= organization.limits.projects) return 'limit_reached';
      const stamp = host.now();
      const id = crypto.randomUUID();
      host.projects.set(id, {
        orgId,
        orgName: organization.name,
        documents: new Map(),
        detail: {
          id,
          title: input.title,
          clientName: input.clientName,
          status: 'draft',
          space: input.space ?? null,
          door: input.door ?? null,
          approvedVersionId: null,
          productionStartedAt: null,
          createdAt: stamp,
          updatedAt: stamp,
          variants: [],
          guests: [],
          comments: [],
          approvals: [],
          survey: null,
        },
      });
      return id;
    },

    update: async (orgId, projectId, patch) => {
      const project = owned(projectId);
      if (!project || project.orgId !== orgId) return no('not_found');
      if (project.detail.status === 'in_production') return no('in_production');
      Object.assign(project.detail, patch);
      touch(project);
      return yes(null);
    },

    addVariant: async (orgId, projectId, { label, creationId }) => {
      const project = owned(projectId);
      const creation = host.memberOrg(orgId)?.creations.get(creationId);
      if (!project || project.orgId !== orgId) return no('not_found');
      if (project.detail.status === 'in_production') return no('in_production');
      if (!creation) return no('creation_missing');
      project.detail.variants.push({ id: crypto.randomUUID(), label, creationId, creationName: creation.name, versions: [] });
      return yes(null);
    },

    shareVersion: async (variantId, expectedRevision, note, dimensions) => {
      const project = [...host.projects.values()].find((candidate) => candidate.detail.variants.some((variant) => variant.id === variantId));
      const organization = project ? host.memberOrg(project.orgId) : null;
      const variant = project?.detail.variants.find((candidate) => candidate.id === variantId);
      if (!project || !organization || !variant) return no('not_found');
      if (project.detail.status === 'in_production') return no('in_production');
      const creation = organization.creations.get(variant.creationId);
      if (!creation || creation.deletedAt !== null) return no('creation_missing');
      if (creation.revision !== expectedRevision) return no('stale');
      const text = new TextEncoder().encode(JSON.stringify(creation.document));
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', text));
      const summary: VersionSummary = {
        id: crypto.randomUUID(),
        variantId,
        number: (variant.versions[0]?.number ?? 0) + 1,
        note,
        sha256: [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
        schemaVersion: creation.schemaVersion,
        dimensions,
        createdAt: host.now(),
      };
      variant.versions.unshift(summary);
      project.documents.set(summary.id, { ...summary, document: structuredClone(creation.document) });
      Object.assign(project.detail, { status: 'shared', approvedVersionId: null, survey: null });
      touch(project);
      return yes(summary);
    },

    getVersion: async (orgId, projectId, versionId) => {
      const project = owned(projectId);
      return (project && project.orgId === orgId ? project.documents.get(versionId) : null) ?? null;
    },

    inviteGuest: async (projectId, email, name) => {
      const project = owned(projectId);
      if (!project) return no('not_found');
      const expiresAt = new Date(Date.parse(host.now()) + THIRTY_DAYS).toISOString();
      const existing = project.detail.guests.find((guest) => guest.email === email);
      if (existing) return yes(Object.assign(existing, { name, expiresAt, revokedAt: null }));
      const guest = { id: crypto.randomUUID(), email, name, expiresAt, revokedAt: null };
      project.detail.guests.push(guest);
      return yes(guest);
    },

    revokeGuest: async (guestId) => {
      const project = [...host.projects.values()].find((candidate) => candidate.detail.guests.some((guest) => guest.id === guestId));
      const guest = project && host.memberOrg(project.orgId) ? project.detail.guests.find((candidate) => candidate.id === guestId) : undefined;
      if (!guest) return no('not_found');
      guest.revokedAt ??= host.now();
      return yes(null);
    },

    addComment: async (projectId, versionId, body) => {
      const project = owned(projectId);
      const organization = project ? host.memberOrg(project.orgId) : null;
      return project && organization ? comment(project, 'member', organization.name, versionId, body) : no('not_found');
    },

    confirmSurvey: async (projectId, space, door) => {
      const project = owned(projectId);
      if (!project) return no('not_found');
      const { status, approvedVersionId } = project.detail;
      if ((status !== 'approved' && status !== 'survey_confirmed') || approvedVersionId === null) return no('not_ready');
      project.detail.survey = { id: crypto.randomUUID(), versionId: approvedVersionId, space, door, confirmedAt: host.now() };
      project.detail.status = 'survey_confirmed';
      touch(project);
      return yes(null);
    },

    startProduction: async (projectId) => {
      const project = owned(projectId);
      if (!project) return no('not_found');
      const { status, approvedVersionId, survey } = project.detail;
      if (status !== 'survey_confirmed' || approvedVersionId === null || survey?.versionId !== approvedVersionId) return no('not_ready');
      Object.assign(project.detail, { status: 'in_production', productionStartedAt: host.now() });
      return yes(null);
    },

    guestProject: async (projectId): Promise<GuestProject | null> => {
      const project = invited(projectId);
      const guest = project?.detail.guests.find((candidate) => candidate.email === user.email?.toLowerCase());
      if (!project || !guest) return null;
      const { id, title, status, approvedVersionId, space, door, variants, comments, approvals } = project.detail;
      const last = approvals[0];
      return structuredClone({
        project: { id, title, status, approvedVersionId, space, door },
        organization: host.guestOrg(project.orgId) ?? { name: project.orgName, slug: 'atelier', brand: { primary: null, accent: null, logoVersion: null } },
        guest: { email: guest.email, name: guest.name, expiresAt: guest.expiresAt },
        variants: variants.flatMap((variant) => {
          const version = variant.versions[0] ? project.documents.get(variant.versions[0].id) : undefined;
          return version ? [{ id: variant.id, label: variant.label, version }] : [];
        }),
        comments,
        decision: last ? { versionId: last.versionId, decision: last.decision, decidedAt: last.decidedAt } : null,
      });
    },

    guestGuide: async (projectId, mark) => {
      const project = invited(projectId);
      const email = user.email?.toLowerCase();
      if (!project || !email) return null;
      const key = `${projectId}/${email}`;
      if (mark) host.guestGuides.add(key);
      return host.guestGuides.has(key);
    },

    guestComment: async (projectId, versionId, body) => {
      const project = invited(projectId);
      const guest = project?.detail.guests.find((candidate) => candidate.email === user.email?.toLowerCase());
      return project && guest ? comment(project, 'guest', guest.name || guest.email, versionId, body) : no('not_found');
    },

    guestDecide: async (projectId, versionId, decision, text): Promise<ProjectResult<Approval>> => {
      const project = invited(projectId);
      if (!project) return no('not_found');
      const variant = project.detail.variants.find((candidate) => candidate.versions.some((version) => version.id === versionId));
      const version = variant?.versions.find((candidate) => candidate.id === versionId);
      if (!variant || !version) return no('not_found');
      if (!['shared', 'changes_requested', 'approved'].includes(project.detail.status)) return no('not_ready');
      if (variant.versions[0]?.id !== versionId) return no('superseded');
      const approval: Approval = {
        id: crypto.randomUUID(),
        versionId,
        versionNumber: version.number,
        decision,
        comment: text,
        guestEmail: user.email?.toLowerCase() ?? '',
        sha256: version.sha256,
        dimensions: version.dimensions,
        decidedAt: host.now(),
      };
      project.detail.approvals.unshift(approval);
      Object.assign(project.detail, {
        status: decision === 'approved' ? 'approved' : 'changes_requested',
        approvedVersionId: decision === 'approved' ? versionId : null,
        survey: null,
      });
      touch(project);
      return yes(approval);
    },
  };
}
