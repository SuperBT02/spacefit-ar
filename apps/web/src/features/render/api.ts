import {
  createRenderResponseSchema,
  guestRendersResponseSchema,
  listRendersResponseSchema,
  renderFileResponseSchema,
  renderSchema,
  type CreateRenderRequest,
  type CreateRenderResponse,
  type GuestRender,
  type ListRendersResponse,
  type Render,
  type RenderFileResponse,
} from '@spacefit/contracts';
import { request } from '@/features/account/api';

export const fetchRenders = (orgId: string): Promise<ListRendersResponse> => request(listRendersResponseSchema, '/v1/renders', { method: 'GET', orgId });

/** Réserve un rendu : rend le lien d'envoi du modèle. Rien n'est encore calculé. */
export const createRender = (orgId: string, body: CreateRenderRequest): Promise<CreateRenderResponse> =>
  request(createRenderResponseSchema, '/v1/renders', { method: 'POST', orgId, body });

/** Le modèle est envoyé : le rendu part. */
export const startRender = (orgId: string, renderId: string): Promise<Render> => request(renderSchema, `/v1/renders/${renderId}/start`, { method: 'POST', orgId });

/** Lien signé de courte durée vers l'image d'un rendu réussi. */
export const fetchRenderFile = (orgId: string, renderId: string): Promise<RenderFileResponse> =>
  request(renderFileResponseSchema, `/v1/renders/${renderId}/file`, { method: 'GET', orgId });

/** Joint un rendu réussi à une version figée (le client invité du projet le verra), ou l'en détache. */
export const attachRender = (orgId: string, renderId: string, versionId: string | null): Promise<Render> =>
  request(renderSchema, `/v1/renders/${renderId}/version`, { method: 'PUT', orgId, body: { versionId } });

const guestPath = (projectId: string): string => `/v1/guest/projects/${encodeURIComponent(projectId)}/renders`;

/** Rendus que le client invité voit dans son projet. */
export async function fetchGuestRenders(projectId: string): Promise<GuestRender[]> {
  return (await request(guestRendersResponseSchema, guestPath(projectId), { method: 'GET' })).renders;
}

export const fetchGuestRenderFile = (projectId: string, renderId: string): Promise<RenderFileResponse> =>
  request(renderFileResponseSchema, `${guestPath(projectId)}/${renderId}/file`, { method: 'GET' });
