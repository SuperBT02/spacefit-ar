import {
  approvalSchema,
  commentRequestSchema,
  commentSchema,
  createProjectRequestSchema,
  decisionRequestSchema,
  guestProjectSchema,
  inviteGuestRequestSchema,
  inviteGuestResponseSchema,
  listProjectsResponseSchema,
  projectDetailSchema,
  versionSchema,
  versionSummarySchema,
  type Approval,
  type CommentRequest,
  type CreateProjectRequest,
  type DecisionRequest,
  type GuestProject,
  type InviteGuestRequest,
  type InviteGuestResponse,
  type ProjectComment,
  type ProjectDetail,
  type ProjectSummary,
  type SurveyRequest,
  type UpdateProjectRequest,
  type Version,
  type VersionSummary,
} from '@spacefit/contracts';
import { z } from 'zod';
import { request } from '@/features/account/api';

/* Appels de l'API pour les projets clients. L'atelier actif part dans l'en-tête ; l'API le vérifie. */

const done = z.object({ ok: z.literal(true) });
const path = (projectId: string, rest = ''): string => `/v1/projects/${encodeURIComponent(projectId)}${rest}`;

export async function listProjects(orgId: string): Promise<ProjectSummary[]> {
  return (await request(listProjectsResponseSchema, '/v1/projects', { method: 'GET', orgId })).projects;
}

export function getProject(orgId: string, projectId: string): Promise<ProjectDetail> {
  return request(projectDetailSchema, path(projectId), { method: 'GET', orgId });
}

export function createProject(orgId: string, input: CreateProjectRequest): Promise<ProjectDetail> {
  return request(projectDetailSchema, '/v1/projects', { method: 'POST', orgId, body: createProjectRequestSchema.parse(input) });
}

export function updateProject(orgId: string, projectId: string, patch: UpdateProjectRequest): Promise<ProjectDetail> {
  return request(projectDetailSchema, path(projectId), { method: 'PATCH', orgId, body: patch });
}

export function addVariant(orgId: string, projectId: string, input: { label: string; creationId: string }): Promise<ProjectDetail> {
  return request(projectDetailSchema, path(projectId, '/variants'), { method: 'POST', orgId, body: input });
}

/** Fige la création de la variante en une nouvelle version et la rend visible au client. */
export function shareVersion(orgId: string, projectId: string, variantId: string, note: string): Promise<VersionSummary> {
  return request(versionSummarySchema, path(projectId, `/variants/${encodeURIComponent(variantId)}/versions`), { method: 'POST', orgId, body: { note } });
}

export function getVersion(orgId: string, projectId: string, versionId: string): Promise<Version> {
  return request(versionSchema, path(projectId, `/versions/${encodeURIComponent(versionId)}`), { method: 'GET', orgId });
}

export function inviteGuest(orgId: string, projectId: string, input: InviteGuestRequest): Promise<InviteGuestResponse> {
  return request(inviteGuestResponseSchema, path(projectId, '/guests'), { method: 'POST', orgId, body: inviteGuestRequestSchema.parse(input) });
}

export async function revokeGuest(orgId: string, projectId: string, guestId: string): Promise<void> {
  await request(done, path(projectId, `/guests/${encodeURIComponent(guestId)}`), { method: 'DELETE', orgId });
}

export function addComment(orgId: string, projectId: string, input: CommentRequest): Promise<ProjectComment> {
  return request(commentSchema, path(projectId, '/comments'), { method: 'POST', orgId, body: commentRequestSchema.parse(input) });
}

export function confirmSurvey(orgId: string, projectId: string, input: SurveyRequest): Promise<ProjectDetail> {
  return request(projectDetailSchema, path(projectId, '/survey'), { method: 'POST', orgId, body: input });
}

export function startProduction(orgId: string, projectId: string): Promise<ProjectDetail> {
  return request(projectDetailSchema, path(projectId, '/production'), { method: 'POST', orgId });
}

/* ── Client final : aucune organisation, l'API vérifie l'invitation pour ce projet ───── */

const guestPath = (projectId: string, rest = ''): string => `/v1/guest/projects/${encodeURIComponent(projectId)}${rest}`;

export function getGuestProject(projectId: string): Promise<GuestProject> {
  return request(guestProjectSchema, guestPath(projectId), { method: 'GET' });
}

export function addGuestComment(projectId: string, input: CommentRequest): Promise<ProjectComment> {
  return request(commentSchema, guestPath(projectId, '/comments'), { method: 'POST', body: commentRequestSchema.parse(input) });
}

export function sendDecision(projectId: string, input: DecisionRequest): Promise<Approval> {
  return request(approvalSchema, guestPath(projectId, '/decision'), { method: 'POST', body: decisionRequestSchema.parse(input) });
}
