import {
  aiBudgetSchema,
  aiLimitsSchema,
  type AiBudget,
  type AiLimits,
  adminContentSchema,
  adminCreateOrganizationResponseSchema,
  adminLogResponseSchema,
  adminOrganizationDetailSchema,
  adminOrganizationSchema,
  adminOverviewSchema,
  adminUsageResponseSchema,
  domainCheckSchema,
  workshopDomainResponseSchema,
  type AdminContent,
  type AdminCreateOrganizationRequest,
  type AdminCreateOrganizationResponse,
  type AdminOrganization,
  type AdminOrganizationDetail,
  type AdminOverview,
  type AdminUsageResponse,
  type AuditKind,
  type AuditLine,
  type OrgLimits,
  type UsagePeriod,
  type WorkshopDomainResponse,
} from '@spacefit/contracts';
import { z } from 'zod';
import { request, send } from '@/features/account/api';

/* Espace admin : chaque appel est vérifié par la base (compte inscrit, deux preuves récentes). */

/** Inscrit la connexion au journal. Sans effet visible : un échec n'empêche pas d'entrer. */
export async function recordAdminSignIn(): Promise<void> {
  await send('/v1/admin/session', { method: 'POST' }).catch(() => undefined);
}

export const fetchOverview = (): Promise<AdminOverview> => request(adminOverviewSchema, '/v1/admin/overview', { method: 'GET' });

export const fetchUsage = (period: UsagePeriod, offset: number): Promise<AdminUsageResponse> =>
  request(adminUsageResponseSchema, `/v1/admin/usage?period=${period}&offset=${offset}`, { method: 'GET' });

export async function fetchOrganizations(): Promise<AdminOrganization[]> {
  return (await request(z.object({ organizations: z.array(adminOrganizationSchema) }), '/v1/admin/organizations', { method: 'GET' })).organizations;
}

export const fetchOrganization = (orgId: string): Promise<AdminOrganizationDetail> =>
  request(adminOrganizationDetailSchema, `/v1/admin/organizations/${orgId}`, { method: 'GET' });

export const createWorkshop = (body: AdminCreateOrganizationRequest): Promise<AdminCreateOrganizationResponse> =>
  request(adminCreateOrganizationResponseSchema, '/v1/admin/organizations', { method: 'POST', body });

export const setWorkshopStatus = (orgId: string, status: 'active' | 'suspended', reason: string): Promise<AdminCreateOrganizationResponse> =>
  request(adminCreateOrganizationResponseSchema, `/v1/admin/organizations/${orgId}/status`, { method: 'POST', body: { status, reason } });

export const setWorkshopLimits = (orgId: string, limits: OrgLimits): Promise<AdminOrganization> =>
  request(adminOrganizationSchema, `/v1/admin/organizations/${orgId}/limits`, { method: 'PUT', body: limits });

export const inviteToWorkshop = (orgId: string, email: string, role: 'owner' | 'member'): Promise<AdminCreateOrganizationResponse> =>
  request(adminCreateOrganizationResponseSchema, `/v1/admin/organizations/${orgId}/invites`, { method: 'POST', body: { email, role } });

export const openWorkshopContent = (orgId: string, reason: string): Promise<AdminContent> =>
  request(adminContentSchema, `/v1/admin/organizations/${orgId}/content`, { method: 'POST', body: { reason } });

const adminDomainSchema = workshopDomainResponseSchema.extend({ check: domainCheckSchema.nullable() });
export type AdminDomain = z.infer<typeof adminDomainSchema>;

/** Adresse d'un atelier, avec la lecture du DNS de son domaine propre faite à l'instant. */
export const fetchWorkshopDomain = (orgId: string): Promise<AdminDomain> => request(adminDomainSchema, `/v1/admin/organizations/${orgId}/domain`, { method: 'GET' });

export const setWorkshopDomain = (orgId: string, change: { allowed?: boolean; status?: 'pending' | 'active' }): Promise<WorkshopDomainResponse> =>
  request(workshopDomainResponseSchema, `/v1/admin/organizations/${orgId}/domain`, { method: 'POST', body: change });

export async function fetchLog(kind: AuditKind | null): Promise<AuditLine[]> {
  return (await request(adminLogResponseSchema, `/v1/admin/log${kind ? `?kind=${kind}` : ''}`, { method: 'GET' })).lines;
}

/* Assistant et rendus (phase 5) : coût réel du mois, limites par atelier, plafond. */

export const fetchAiBudget = (): Promise<AiBudget> => request(aiBudgetSchema, '/v1/admin/ai', { method: 'GET' });

export const setAiLimits = (orgId: string, limits: AiLimits): Promise<AiLimits> =>
  request(aiLimitsSchema, `/v1/admin/organizations/${orgId}/ai-limits`, { method: 'PUT', body: limits });

export const setAiCeiling = (ceilingUsd: number, reason: string): Promise<AiBudget> =>
  request(aiBudgetSchema, '/v1/admin/ai/ceiling', { method: 'PUT', body: { ceilingUsd, reason } });
