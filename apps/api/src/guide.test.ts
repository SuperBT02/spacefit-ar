import { guestGuideResponseSchema, guideStateSchema, ORG_HEADER } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { MemoryBackend } from './testing/memoryBackend';
import { seedProject, type Call } from './testing/projectFlow';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const CHLOE = { id: 'cccccccc-0000-4000-8000-000000000003', email: 'chloe@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const SONIA = { id: 'dddddddd-0000-4000-8000-000000000004', email: 'sonia@example.test' };

let backend: MemoryBackend;
let call: Call;
let orgA: string;

async function guide(token: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await call(body === undefined ? 'GET' : 'POST', '/v1/workshop/guide', token, body, headers);
  return { status: response.status, state: response.ok ? guideStateSchema.parse(await response.json()) : null };
}

beforeEach(() => {
  backend = new MemoryBackend();
  for (const [token, user] of [['alice', ALICE], ['chloe', CHLOE], ['bob', BOB], ['sonia', SONIA]] as const) backend.addUser(token, user);
  orgA = backend.seedOrganization(ALICE, 'Atelier A', 'atelier-a');
  backend.organizations.get(orgA)?.members.set(CHLOE.id, 'member');
  backend.seedOrganization(BOB, 'Atelier B', 'atelier-b');
  const app = createApp(backend, { allowedOrigins: [] });
  call = (method, path, token, body, headers = {}) =>
    Promise.resolve(
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
});

describe('first sign-in guide', () => {
  it('shows everything to a new account, then remembers what was seen or skipped', async () => {
    expect((await guide('alice')).state).toEqual({ seen: [], stopped: false });
    expect((await guide('alice', { action: 'seen', page: 'welcome' })).state).toEqual({ seen: ['welcome'], stopped: false });
    await guide('alice', { action: 'seen', page: 'studio' });
    // Vue deux fois (deux onglets) : la page ne figure qu'une fois.
    expect((await guide('alice', { action: 'seen', page: 'studio' })).state?.seen).toEqual(['welcome', 'studio']);
    // Un autre appareil relit le même état : le guide ne revient pas.
    expect((await guide('alice')).state?.seen).toEqual(['welcome', 'studio']);
  });

  it('stops the whole guide, and starts it over on request', async () => {
    await guide('alice', { action: 'seen', page: 'projects' });
    expect((await guide('alice', { action: 'stop' })).state).toEqual({ seen: ['projects'], stopped: true });
    expect((await guide('alice', { action: 'restart' })).state).toEqual({ seen: [], stopped: false });
  });

  it('refuses an unknown page or action', async () => {
    expect((await guide('alice', { action: 'seen', page: 'admin' })).status).toBe(400);
    expect((await guide('alice', { action: 'seen' })).status).toBe(400);
    expect((await guide('alice', { action: 'erase' })).status).toBe(400);
    expect((await guide('alice', {})).status).toBe(400);
    expect((await guide('alice')).state).toEqual({ seen: [], stopped: false });
  });

  it('keeps one state per person, even inside the same workshop', async () => {
    await guide('alice', { action: 'stop' });
    expect((await guide('chloe')).state).toEqual({ seen: [], stopped: false });
  });

  it('never reads or changes the guide of another workshop', async () => {
    await guide('alice', { action: 'seen', page: 'welcome' });
    const denied = backend.deniedByDatabase;
    // Bob désigne l'atelier d'Alice : l'API refuse avant la base.
    expect((await guide('bob', undefined, { [ORG_HEADER]: orgA })).status).toBe(403);
    expect((await guide('bob', { action: 'stop' }, { [ORG_HEADER]: orgA })).status).toBe(403);
    expect(backend.deniedByDatabase).toBe(denied);
    expect((await guide('bob')).state).toEqual({ seen: [], stopped: false });
    expect((await guide('alice')).state).toEqual({ seen: ['welcome'], stopped: false });
  });

  it('gives no guide to an account without a workshop', async () => {
    expect((await guide('sonia')).status).toBe(403);
  });
});

describe('guest welcome card', () => {
  it('is shown once to an invited client and to nobody else', async () => {
    const seed = await seedProject(call, 'alice', orgA);
    const path = `/v1/guest/projects/${seed.projectId}/guide`;
    // Pas encore invitée : même réponse que pour un projet inconnu.
    expect((await call('GET', path, 'sonia')).status).toBe(404);
    expect((await call('POST', `/v1/projects/${seed.projectId}/guests`, 'alice', { email: SONIA.email, name: 'Sonia' })).status).toBe(201);

    expect(guestGuideResponseSchema.parse(await (await call('GET', path, 'sonia')).json())).toEqual({ seen: false });
    expect(guestGuideResponseSchema.parse(await (await call('POST', path, 'sonia')).json())).toEqual({ seen: true });
    expect(guestGuideResponseSchema.parse(await (await call('GET', path, 'sonia')).json())).toEqual({ seen: true });

    expect((await call('POST', path, 'bob')).status).toBe(404);
    expect((await call('GET', '/v1/guest/projects/pas-un-identifiant/guide', 'sonia')).status).toBe(404);
  });
});
