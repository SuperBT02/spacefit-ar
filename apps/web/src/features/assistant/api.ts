import { assistantEditResponseSchema, assistantStatusSchema, type AssistantEditRequest, type AssistantEditResponse, type AssistantStatus } from '@spacefit/contracts';
import { request } from '@/features/account/api';

export function fetchAssistantStatus(orgId: string): Promise<AssistantStatus> {
  return request(assistantStatusSchema, '/v1/workshop/assistant', { method: 'GET', orgId });
}

/** Envoie la demande et la fiche du meuble. Rend le plan de l'assistant : rien n'est appliqué côté serveur. */
export function requestEdit(orgId: string, body: AssistantEditRequest): Promise<AssistantEditResponse> {
  return request(assistantEditResponseSchema, '/v1/workshop/assistant/edit', { method: 'POST', orgId, body });
}
