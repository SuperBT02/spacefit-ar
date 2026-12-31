import { assistantEditResponseSchema, assistantStatusSchema, ORG_HEADER } from '@spacefit/contracts';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { mockAssistant, type Assistant } from '../src/assistant/assistant';
import { supabaseBackend } from '../src/supabaseBackend';
import { authOptions, orgFor, publishableKey, service, url } from './support';

/**
 * Assistant de cotes de bout en bout : vraie session Supabase, vraies fonctions de la base,
 * assistant simulé (aucun appel au fournisseur). Tourne uniquement sur le Supabase local
 * (`npm run test:integration`).
 */
const run = Date.now().toString(36);

async function account(label: string): Promise<string> {
  const email = `${label}-${run}@spacefit.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const created = await service().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const session = await createClient(url, publishableKey, { auth: authOptions }).auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw session.error ?? new Error('no session');
  return session.data.session.access_token;
}

const sheet = {
  kind: 'Bibliothèque sur-mesure',
  name: 'Trame',
  params: [{ key: 'l', label: 'Largeur', kind: 'length', value: 160, min: 60, max: 240, step: 1 }],
  rules: [],
  finishes: [{ id: 'chene-argile', label: 'Chêne et argile' }],
  finishId: 'chene-argile',
};

/** Le mode simulé, avec un coût, pour vérifier que la base le garde. */
const priced: Assistant = {
  proposeMaterials: mockAssistant.proposeMaterials,
  async proposeEdit(question) {
    const reply = await mockAssistant.proposeEdit(question);
    return reply.ok ? { ...reply, usage: { model: 'claude-sonnet-5-6', inputTokens: 2480, outputTokens: 150, costUsd: 0.00646 } } : reply;
  },
};

describe('dimension assistant on local Supabase', () => {
  const app = createApp(supabaseBackend({ url, publishableKey }), { allowedOrigins: [], assistant: priced });
  let key = 0;
  const ask = async (token: string, orgId: string, request: string, extra: Record<string, unknown> = {}) => {
    key += 1;
    const response = await app.request('/v1/workshop/assistant/edit', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', [ORG_HEADER]: orgId },
      body: JSON.stringify({ sheet, request, idempotencyKey: `it-${run}-${key}`, ...extra }),
    });
    return { status: response.status, ok: response.ok ? assistantEditResponseSchema.parse(await response.json()) : null };
  };
  const usage = async (token: string, orgId: string) => {
    const response = await app.request('/v1/workshop/assistant', { headers: { authorization: `Bearer ${token}`, [ORG_HEADER]: orgId } });
    return response.ok ? assistantStatusSchema.parse(await response.json()).usage : null;
  };

  it('counts a request, not a failure nor the answer to a question, and keeps two workshops apart (EF-32, EF-34)', async () => {
    const [alice, bob] = await Promise.all([account('p5-alice'), account('p5-bob')]);
    const [orgA, orgB] = await Promise.all([orgFor(alice, 'Atelier P5 A', `p5-a-${run}`), orgFor(bob, 'Atelier P5 B', `p5-b-${run}`)]);
    const limited = await service().from('organizations').update({ assistant_limit: 2 }).eq('id', orgA);
    expect(limited.error).toBeNull();

    const first = await ask(alice, orgA, 'Passe la largeur à 180 cm.');
    expect(first.ok?.plan.outcome).toBe('apply');
    expect(first.ok?.usage).toMatchObject({ limit: 2, used: 1, paused: false });

    expect((await ask(alice, orgA, 'panne du service')).status).toBe(503);
    expect((await usage(alice, orgA))?.used).toBe(1);

    const question = await ask(alice, orgA, 'Ajoute 10 à la largeur.');
    expect(question.ok?.plan.outcome).toBe('clarify');
    const answer = await ask(alice, orgA, '10 cm', { answerTo: 'Ajoute 10 à la largeur.', followUp: question.ok?.task });
    expect(answer.ok?.usage.used).toBe(2);

    expect((await ask(alice, orgA, 'Passe la largeur à 180 cm.')).status).toBe(403);

    expect((await usage(bob, orgB))?.used).toBe(0);
    expect((await ask(bob, orgA, 'Passe la largeur à 180 cm.')).status).toBe(403);
    expect(await usage(bob, orgA)).toBeNull();

    // Le coût réel est gardé par tâche, échec compris ; le texte de la demande ne l'est pas.
    const tasks = await service().from('ai_tasks').select('*').eq('org_id', orgA).order('created_at');
    expect(tasks.error).toBeNull();
    const rows = (tasks.data ?? []) as { state: string; counted: boolean; cost_usd: number; model: string }[];
    expect(rows.map((row) => row.state)).toEqual(['confirmed', 'released', 'confirmed', 'confirmed']);
    expect(rows.map((row) => row.counted)).toEqual([true, true, true, false]);
    expect(Number(rows[0]?.cost_usd)).toBeCloseTo(0.00646, 5);
    expect(JSON.stringify(tasks.data)).not.toContain('largeur');
  });
});
