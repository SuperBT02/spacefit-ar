import { guestGuideResponseSchema, guideStateSchema, type GuideState, type GuideUpdateRequest } from '@spacefit/contracts';
import { request } from '@/features/account/api';

export function fetchGuide(orgId: string): Promise<GuideState> {
  return request(guideStateSchema, '/v1/workshop/guide', { method: 'GET', orgId });
}

export function updateGuide(orgId: string, body: GuideUpdateRequest): Promise<GuideState> {
  return request(guideStateSchema, '/v1/workshop/guide', { method: 'POST', orgId, body });
}

const guestPath = (projectId: string): string => `/v1/guest/projects/${encodeURIComponent(projectId)}/guide`;

/** La carte d'accueil du client invité a-t-elle déjà été vue ? */
export async function fetchGuestGuideSeen(projectId: string): Promise<boolean> {
  return (await request(guestGuideResponseSchema, guestPath(projectId), { method: 'GET' })).seen;
}

export async function markGuestGuideSeen(projectId: string): Promise<void> {
  await request(guestGuideResponseSchema, guestPath(projectId), { method: 'POST' });
}
