import { creationConflictSchema, creationSchema, guideStateSchema, listCreationsResponseSchema, meResponseSchema, ORG_HEADER } from '@spacefit/contracts';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { supabaseBackend } from '../src/supabaseBackend';
import { orgFor } from './support';

/**
 * Isolation de bout en bout : vraie session Supabase, vraie RLS, vraie API.
 * Tourne uniquement sur le Supabase local (`npm run test:integration`).
 */
declare const process: { env: Record<string, string | undefined> };

const url = process.env.SUPABASE_TEST_URL ?? '';
const publishableKey = process.env.SUPABASE_TEST_PUBLISHABLE_KEY ?? '';
const secretKey = process.env.SUPABASE_TEST_SECRET_KEY ?? '';

const run = Date.now().toString(36);
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

function doc(id: string, name: string): Record<string, unknown> {
  return { schemaVersion: 1, id, name, rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 1, updatedAt: 1 } };
}

async function signUp(label: string): Promise<string> {
  const email = `${label}-${run}@spacefit.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const admin = createClient(url, secretKey, { auth });
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const session = await createClient(url, publishableKey, { auth }).auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw session.error ?? new Error('no session');
  return session.data.session.access_token;
}

describe('API on local Supabase: two isolated organizations', () => {
  const app = createApp(supabaseBackend({ url, publishableKey }), { allowedOrigins: [] });
  let alice = '';
  let bob = '';
  let orgA = '';
  let orgB = '';

  function call(method: string, path: string, token: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return Promise.resolve(
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }

  beforeAll(async () => {
    [alice, bob] = await Promise.all([signUp('alice'), signUp('bob')]);
    orgA = await orgFor(alice, 'Atelier A', `atelier-a-${run}`);
    orgB = await orgFor(bob, 'Atelier B', `atelier-b-${run}`);
  });

  it('rejects a forged or anonymous token', async () => {
    expect((await call('GET', '/v1/me', 'not-a-jwt')).status).toBe(401);
    expect((await call('GET', '/v1/me', publishableKey)).status).toBe(401);
  });

  it('shows each user only their own organization', async () => {
    const me = meResponseSchema.parse(await (await call('GET', '/v1/me', alice)).json());
    expect(me.organizations.map((organization) => organization.id)).toEqual([orgA]);
    expect(me.organizations[0]?.role).toBe('owner');
  });

  it('no longer lets a signed-in artisan create a workshop', async () => {
    expect((await call('POST', '/v1/organizations', bob, { name: 'Copie', slug: `copie-${run}` })).status).toBe(404);
    const direct = await createClient(url, publishableKey, { auth, global: { headers: { Authorization: `Bearer ${bob}` } } }).rpc('create_organization', {
      org_name: 'Copie',
      org_slug: `copie-${run}`,
    });
    expect(direct.error?.code).toBe('42501');
  });

  it('keeps the first sign-in guide with the account, sealed from the other workshop', async () => {
    const state = async (response: Response) => guideStateSchema.parse(await response.json());
    expect(await state(await call('GET', '/v1/workshop/guide', alice))).toEqual({ seen: [], stopped: false });
    expect(await state(await call('POST', '/v1/workshop/guide', alice, { action: 'seen', page: 'welcome' }))).toEqual({ seen: ['welcome'], stopped: false });
    expect(await state(await call('POST', '/v1/workshop/guide', alice, { action: 'stop' }))).toEqual({ seen: ['welcome'], stopped: true });
    expect((await call('POST', '/v1/workshop/guide', bob, { action: 'restart' }, { [ORG_HEADER]: orgA })).status).toBe(403);
    expect(await state(await call('GET', '/v1/workshop/guide', bob))).toEqual({ seen: [], stopped: false });
    // Autour de l'API : la base refuse seule, et ne montre à Bob aucune ligne d'Alice.
    const direct = createClient(url, publishableKey, { auth, global: { headers: { Authorization: `Bearer ${bob}` } } });
    expect((await direct.rpc('update_guide', { target_org: orgA, what: 'restart' })).error?.code).toBe('SF404');
    expect((await direct.from('guide_states').select('org_id')).data).toEqual([]);
    expect(await state(await call('POST', '/v1/workshop/guide', alice, { action: 'restart' }))).toEqual({ seen: [], stopped: false });
  });

  it('syncs a creation with revisions and conflicts', async () => {
    const created = await call('PUT', '/v1/creations/c_table', alice, { baseRevision: 0, document: doc('c_table', 'Table de A') });
    expect(created.status).toBe(201);
    expect(creationSchema.parse(await created.json()).revision).toBe(1);

    const updated = await call('PUT', '/v1/creations/c_table', alice, { baseRevision: 1, document: doc('c_table', 'Table de A, v2') });
    expect(creationSchema.parse(await updated.json())).toMatchObject({ revision: 2, name: 'Table de A, v2' });

    const stale = await call('PUT', '/v1/creations/c_table', alice, { baseRevision: 1, document: doc('c_table', 'Vieille copie') });
    expect(stale.status).toBe(409);
    expect(creationConflictSchema.parse(await stale.json()).current.revision).toBe(2);

    const again = await call('PUT', '/v1/creations/c_table', alice, { baseRevision: 0, document: doc('c_table', 'Doublon') });
    expect(again.status).toBe(409);
  });

  it('keeps the two organizations watertight', async () => {
    expect((await call('PUT', '/v1/creations/c_table', bob, { baseRevision: 0, document: doc('c_table', 'Table de B') })).status).toBe(201);

    const forBob = listCreationsResponseSchema.parse(await (await call('GET', '/v1/creations', bob)).json());
    expect(forBob.creations.map((creation) => creation.name)).toEqual(['Table de B']);
    const forAlice = listCreationsResponseSchema.parse(await (await call('GET', '/v1/creations', alice)).json());
    expect(forAlice.creations.map((creation) => creation.name)).toEqual(['Table de A, v2']);

    expect((await call('GET', '/v1/creations', alice, undefined, { [ORG_HEADER]: orgB })).status).toBe(403);
    expect((await call('PUT', '/v1/creations/c_table', alice, { baseRevision: 1, document: doc('c_table', 'Piraté') }, { [ORG_HEADER]: orgB })).status).toBe(403);
  });

  it('is still watertight when the API check is bypassed: the database refuses on its own', async () => {
    // On parle directement à PostgREST avec la session d'Alice, comme le ferait un attaquant.
    const direct = createClient(url, publishableKey, { auth, global: { headers: { Authorization: `Bearer ${alice}` } } });
    const read = await direct.from('creations').select('id').eq('org_id', orgB);
    expect(read.data).toEqual([]);
    const write = await direct.from('creations').insert({ org_id: orgB, id: 'c_intrus', name: 'Intrus', schema_version: 1, document: {} });
    expect(write.error?.code).toBe('42501');
    const hijack = await direct.from('creations').update({ name: 'Piraté', revision: 2 }).eq('org_id', orgB).select('id');
    expect(hijack.data ?? []).toEqual([]);
    const join = await direct.from('memberships').insert({ org_id: orgB, user_id: '00000000-0000-4000-8000-000000000000', role: 'owner' });
    expect(join.error?.code).toBe('42501');

    const bobs = creationSchema.parse(await (await call('GET', '/v1/creations/c_table', bob)).json());
    expect(bobs).toMatchObject({ name: 'Table de B', revision: 1 });
  });

  it('marks a deleted creation instead of erasing it', async () => {
    const removed = await call('PUT', '/v1/creations/c_table', alice, { baseRevision: 2, document: doc('c_table', 'Table de A, v2'), deleted: true });
    expect(creationSchema.parse(await removed.json()).deletedAt).not.toBeNull();
  });
});
