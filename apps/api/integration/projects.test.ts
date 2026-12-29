import { versionSummarySchema } from '@spacefit/contracts';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { supabaseBackend } from '../src/supabaseBackend';
import { expectSealed, runApprovalFlow, seedProject, type Call } from '../src/testing/projectFlow';
import { orgFor } from './support';

/**
 * Projets clients de bout en bout : vraie session Supabase, vraie RLS, vraies fonctions de la base.
 * Tourne uniquement sur le Supabase local (`npm run test:integration`).
 */
declare const process: { env: Record<string, string | undefined> };

const url = process.env.SUPABASE_TEST_URL ?? '';
const publishableKey = process.env.SUPABASE_TEST_PUBLISHABLE_KEY ?? '';
const secretKey = process.env.SUPABASE_TEST_SECRET_KEY ?? '';

const run = Date.now().toString(36);
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

async function signUp(label: string): Promise<{ token: string; email: string }> {
  const email = `${label}-${run}@spacefit.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const admin = createClient(url, secretKey, { auth });
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const session = await createClient(url, publishableKey, { auth }).auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw session.error ?? new Error('no session');
  return { token: session.data.session.access_token, email };
}

describe('client projects on local Supabase', () => {
  const app = createApp(supabaseBackend({ url, publishableKey }), { allowedOrigins: [] });
  const call: Call = (method, path, token, body, headers = {}) =>
    Promise.resolve(
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  it('goes from a first version to production, refusing every shortcut (EF-03, EF-05, EF-06)', async () => {
    const [artisan, client] = await Promise.all([signUp('p2-artisan'), signUp('p2-client')]);
    const seed = await seedProject(call, artisan.token, await orgFor(artisan.token, 'Atelier', `p2-flow-${run}`));
    await runApprovalFlow(call, artisan.token, client, seed);
  });

  it('keeps a project sealed from another workshop and from another project’s client (EF-04, EF-40)', async () => {
    const [alice, bob, hedi] = await Promise.all([signUp('p2-alice'), signUp('p2-bob'), signUp('p2-hedi')]);
    const a = await seedProject(call, alice.token, await orgFor(alice.token, 'Atelier', `p2-a-${run}`));
    const b = await seedProject(call, bob.token, await orgFor(bob.token, 'Atelier', `p2-b-${run}`));
    expect((await call('POST', `/v1/projects/${b.projectId}/guests`, bob.token, { email: hedi.email })).status).toBe(201);
    const shared = await call('POST', `/v1/projects/${a.projectId}/variants/${a.variantId}/versions`, alice.token, {});
    const versionId = versionSummarySchema.parse(await shared.json()).id;

    await expectSealed(call, bob.token, a, versionId);
    await expectSealed(call, hedi.token, a, versionId);

    // En contournant l'API, avec la session du client d'un autre projet : aucune table ne répond.
    const direct = createClient(url, publishableKey, { auth, global: { headers: { Authorization: `Bearer ${hedi.token}` } } });
    for (const table of ['projects', 'variants', 'document_versions', 'project_guests', 'comments', 'approvals', 'site_surveys']) {
      const { data } = await direct.from(table).select('*');
      expect([table, data ?? []]).toEqual([table, []]);
    }
    expect((await direct.rpc('guest_project', { target_project: a.projectId })).data).toBeNull();
  });
});
