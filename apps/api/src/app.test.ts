import { creationConflictSchema, creationSchema, listCreationsResponseSchema, meResponseSchema, ORG_HEADER, organizationSchema } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { MemoryBackend } from './testing/memoryBackend';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const WEB = 'http://localhost:5173';

function doc(id: string, name = 'Table basse'): Record<string, unknown> {
  return { schemaVersion: 1, id, name, rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 1, updatedAt: 1 } };
}

let backend: MemoryBackend;
let app: ReturnType<typeof createApp>;

function call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

async function createOrg(token: string, name: string, slug: string): Promise<string> {
  const response = await call('POST', '/v1/organizations', token, { name, slug });
  expect(response.status).toBe(201);
  return organizationSchema.parse(await response.json()).id;
}

beforeEach(() => {
  backend = new MemoryBackend();
  backend.addUser('alice-token', ALICE);
  backend.addUser('bob-token', BOB);
  app = createApp(backend, { allowedOrigins: [WEB] });
});

describe('session', () => {
  it('answers the health check without a session', async () => {
    expect((await call('GET', '/v1/health')).status).toBe(200);
  });

  it('refuses a missing, malformed or unknown token', async () => {
    expect((await call('GET', '/v1/me')).status).toBe(401);
    expect((await call('GET', '/v1/me', 'forged')).status).toBe(401);
    expect((await call('GET', '/v1/creations', undefined, undefined, { authorization: 'alice-token' })).status).toBe(401);
  });

  it('lists only the organizations of the signed-in user', async () => {
    await createOrg('alice-token', 'Atelier A', 'atelier-a');
    await createOrg('bob-token', 'Atelier B', 'atelier-b');
    const me = meResponseSchema.parse(await (await call('GET', '/v1/me', 'alice-token')).json());
    expect(me.userId).toBe(ALICE.id);
    expect(me.organizations.map((organization) => organization.slug)).toEqual(['atelier-a']);
    expect(me.organizations[0]?.role).toBe('owner');
  });
});

describe('organizations', () => {
  it('rejects an invalid name or slug and a slug already taken', async () => {
    expect((await call('POST', '/v1/organizations', 'alice-token', { name: 'A', slug: 'atelier-a' })).status).toBe(400);
    expect((await call('POST', '/v1/organizations', 'alice-token', { name: 'Atelier', slug: 'Pas Bon' })).status).toBe(400);
    expect((await call('POST', '/v1/organizations', 'alice-token', undefined)).status).toBe(400);
    await createOrg('alice-token', 'Atelier A', 'atelier-a');
    const taken = await call('POST', '/v1/organizations', 'bob-token', { name: 'Autre', slug: 'atelier-a' });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ error: { code: 'slug_taken' } });
  });
});

describe('isolation between two organizations (EF-40)', () => {
  let orgA: string;
  let orgB: string;

  beforeEach(async () => {
    orgA = await createOrg('alice-token', 'Atelier A', 'atelier-a');
    orgB = await createOrg('bob-token', 'Atelier B', 'atelier-b');
    expect((await call('PUT', '/v1/creations/c_shared', 'bob-token', { baseRevision: 0, document: doc('c_shared', 'Secret de B') })).status).toBe(201);
    expect((await call('PUT', '/v1/creations/c_only_b', 'bob-token', { baseRevision: 0, document: doc('c_only_b') })).status).toBe(201);
  });

  it('never lists the other organization’s creations', async () => {
    const list = listCreationsResponseSchema.parse(await (await call('GET', '/v1/creations', 'alice-token')).json());
    expect(list.creations).toEqual([]);
  });

  it('answers 404 for a creation that exists only in the other organization', async () => {
    expect((await call('GET', '/v1/creations/c_only_b', 'alice-token')).status).toBe(404);
  });

  it('refuses to act in another organization named in the request, before reaching the database', async () => {
    const headers = { [ORG_HEADER]: orgB };
    expect((await call('GET', '/v1/creations', 'alice-token', undefined, headers)).status).toBe(403);
    expect((await call('GET', '/v1/creations/c_shared', 'alice-token', undefined, headers)).status).toBe(403);
    expect((await call('PUT', '/v1/creations/c_shared', 'alice-token', { baseRevision: 1, document: doc('c_shared', 'Piraté') }, headers)).status).toBe(403);
    expect((await call('PUT', '/v1/creations/c_new', 'alice-token', { baseRevision: 0, document: doc('c_new') }, headers)).status).toBe(403);
    expect(backend.deniedByDatabase).toBe(0);
  });

  it('gives the same answer for an unknown organization as for a forbidden one', async () => {
    const forbidden = await call('GET', '/v1/creations', 'alice-token', undefined, { [ORG_HEADER]: orgB });
    const unknown = await call('GET', '/v1/creations', 'alice-token', undefined, { [ORG_HEADER]: '00000000-0000-4000-8000-000000000000' });
    expect(unknown.status).toBe(forbidden.status);
    expect(await unknown.json()).toEqual(await forbidden.json());
  });

  it('keeps the same creation id separate in each organization', async () => {
    const created = await call('PUT', '/v1/creations/c_shared', 'alice-token', { baseRevision: 0, document: doc('c_shared', 'Table de A') });
    expect(created.status).toBe(201);
    const mine = creationSchema.parse(await (await call('GET', '/v1/creations/c_shared', 'alice-token')).json());
    const theirs = creationSchema.parse(await (await call('GET', '/v1/creations/c_shared', 'bob-token')).json());
    expect(mine.name).toBe('Table de A');
    expect(theirs.name).toBe('Secret de B');
    expect(theirs.revision).toBe(1);
  });

  it('leaves the other organization untouched after every attempt', async () => {
    await call('PUT', '/v1/creations/c_shared', 'alice-token', { baseRevision: 1, document: doc('c_shared', 'Piraté') });
    await call('PUT', '/v1/creations/c_shared', 'alice-token', { baseRevision: 1, document: doc('c_shared', 'Piraté') }, { [ORG_HEADER]: orgB });
    const list = listCreationsResponseSchema.parse(await (await call('GET', '/v1/creations', 'bob-token')).json());
    expect(list.creations.map((creation) => [creation.id, creation.name, creation.revision]).sort()).toEqual([
      ['c_only_b', 'Table basse', 1],
      ['c_shared', 'Secret de B', 1],
    ]);
    expect(orgA).not.toBe(orgB);
  });

  it('refuses creations to a signed-in user without any organization', async () => {
    backend.addUser('chloe-token', { id: 'cccccccc-0000-4000-8000-000000000003', email: null });
    const response = await call('GET', '/v1/creations', 'chloe-token');
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'no_organization' } });
  });

  it('asks which organization when the user belongs to several', async () => {
    const second = await createOrg('alice-token', 'Second atelier', 'atelier-a2');
    expect((await call('GET', '/v1/creations', 'alice-token')).status).toBe(400);
    expect((await call('GET', '/v1/creations', 'alice-token', undefined, { [ORG_HEADER]: second })).status).toBe(200);
  });
});

describe('creation sync', () => {
  beforeEach(async () => {
    await createOrg('alice-token', 'Atelier A', 'atelier-a');
  });

  it('creates, updates and reports the new revision', async () => {
    const created = creationSchema.parse(await (await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 0, document: doc('c_1') })).json());
    expect(created.revision).toBe(1);
    const updated = await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 1, document: doc('c_1', 'Table haute') });
    expect(updated.status).toBe(200);
    expect(creationSchema.parse(await updated.json())).toMatchObject({ revision: 2, name: 'Table haute', deletedAt: null });
  });

  it('answers 409 with the server copy when the device worked on an old revision', async () => {
    await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 0, document: doc('c_1') });
    await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 1, document: doc('c_1', 'Depuis le téléphone') });
    const stale = await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 1, document: doc('c_1', 'Depuis l’ordinateur') });
    expect(stale.status).toBe(409);
    const conflict = creationConflictSchema.parse(await stale.json());
    expect(conflict.current).toMatchObject({ revision: 2, name: 'Depuis le téléphone' });
  });

  it('answers 409 when a device re-creates an id that already exists', async () => {
    await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 0, document: doc('c_1') });
    expect((await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 0, document: doc('c_1') })).status).toBe(409);
  });

  it('answers 404 when updating a creation the server never saw', async () => {
    expect((await call('PUT', '/v1/creations/c_ghost', 'alice-token', { baseRevision: 3, document: doc('c_ghost') })).status).toBe(404);
  });

  it('keeps a deleted creation as a tombstone the other devices can see', async () => {
    await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 0, document: doc('c_1') });
    const removed = creationSchema.parse(await (await call('PUT', '/v1/creations/c_1', 'alice-token', { baseRevision: 1, document: doc('c_1'), deleted: true })).json());
    expect(removed.deletedAt).not.toBeNull();
    const list = listCreationsResponseSchema.parse(await (await call('GET', '/v1/creations', 'alice-token')).json());
    expect(list.creations).toHaveLength(1);
    expect(list.creations[0]?.deletedAt).not.toBeNull();
  });

  it('refuses a document that is not a valid scene, or whose id differs from the address', async () => {
    const broken = { ...doc('c_1'), rootIds: ['n_missing'] };
    for (const [path, document] of [
      ['/v1/creations/c_1', broken],
      ['/v1/creations/c_1', { hello: 'world' }],
      ['/v1/creations/c_other', doc('c_1')],
    ] as const) {
      const response = await call('PUT', path, 'alice-token', { baseRevision: 0, document });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'invalid_document' } });
    }
    expect((await call('PUT', '/v1/creations/c_1', 'alice-token', { document: doc('c_1') })).status).toBe(400);
    expect((await call('GET', '/v1/creations/not%20valid!', 'alice-token')).status).toBe(400);
  });

  it('refuses an oversized creation', async () => {
    const heavy = { ...doc('c_big'), name: 'x'.repeat(2 * 1024 * 1024 + 1) };
    expect((await call('PUT', '/v1/creations/c_big', 'alice-token', { baseRevision: 0, document: heavy })).status).toBe(413);
  });
});

describe('browser access', () => {
  it('allows only the configured web origin', async () => {
    const allowed = await call('GET', '/v1/health', undefined, undefined, { origin: WEB });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(WEB);
    const other = await call('GET', '/v1/health', undefined, undefined, { origin: 'https://evil.example' });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('never leaks an internal error message', async () => {
    backend.forUser = () => {
      throw new Error('secret connection string');
    };
    const response = await call('GET', '/v1/me', 'alice-token');
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('secret');
  });
});
