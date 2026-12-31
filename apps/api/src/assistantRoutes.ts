import { assistantEditRequestSchema, type AssistantEditResponse, type AssistantStatus } from '@spacefit/contracts';
import type { Hono } from 'hono';
import type { Assistant } from './assistant/assistant';
import { fail, readJson, type Env } from './http';

/**
 * Assistant de cotes (EF-30 à EF-34). La route réserve une demande sur la limite de l'atelier,
 * interroge l'IA, puis solde : confirmée si un plan exploitable revient, rendue sinon. Le plan
 * n'est jamais appliqué ici : le navigateur le passe à `applyEditPlan`, sur le vrai modèle,
 * et l'artisan confirme l'avant et l'après.
 *
 * Seules la phrase de l'artisan et la fiche du meuble partent chez le fournisseur.
 */
export function registerAssistantRoutes(app: Hono<Env>, assistant: Assistant | undefined): void {
  app.get('/v1/workshop/assistant', async (c) => {
    const usage = await c.get('data').assistant.usage(c.get('org').id);
    if (!usage) return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
    return c.json({ enabled: assistant !== undefined, usage } satisfies AssistantStatus);
  });

  app.post('/v1/workshop/assistant/edit', async (c) => {
    const body = assistantEditRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Demande illisible.');
    if (!assistant) return fail(c, 503, 'assistant_unavailable', 'L’assistant n’est pas disponible dans cet environnement.');
    const data = c.get('data').assistant;
    const orgId = c.get('org').id;

    const reserved = await data.reserve(orgId, body.data.idempotencyKey, body.data.followUp);
    if (!reserved.ok) {
      switch (reserved.reason) {
        case 'quota_reached':
          return fail(c, 403, 'assistant_quota_reached', 'Le nombre de demandes du mois est atteint.');
        case 'paused':
          return fail(c, 503, 'assistant_paused', 'L’assistant est en pause pour tous les ateliers jusqu’au mois prochain.');
        case 'duplicate':
          return fail(c, 409, 'conflict', 'Cette demande a déjà été envoyée.');
        case 'forbidden':
          return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
      }
    }

    // Quoi qu'il arrive après la réservation, elle est soldée : une panne ne coûte pas une demande.
    let reply: Awaited<ReturnType<Assistant['proposeEdit']>>;
    try {
      reply = await assistant.proposeEdit({ sheet: body.data.sheet, request: body.data.request, answerTo: body.data.answerTo });
    } catch (error) {
      console.error(error);
      reply = { ok: false, reason: 'unavailable', usage: null };
    }
    await data.settle(reserved.task, reserved.secret, {
      succeeded: reply.ok,
      outcome: reply.ok ? reply.plan.outcome : null,
      model: reply.usage?.model ?? '',
      inputTokens: reply.usage?.inputTokens ?? 0,
      outputTokens: reply.usage?.outputTokens ?? 0,
      costUsd: reply.usage?.costUsd ?? 0,
    });
    if (!reply.ok) return fail(c, 503, 'assistant_unavailable', 'L’assistant n’a pas pu répondre. Cette demande n’est pas décomptée.');

    const usage = await data.usage(orgId);
    if (!usage) return fail(c, 403, 'forbidden', 'Organisation inaccessible.');
    return c.json({ task: reserved.task, plan: reply.plan, usage } satisfies AssistantEditResponse);
  });
}
