import { guestProjectSchema, listProjectsResponseSchema, ORG_HEADER, versionSummarySchema } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { MemoryBackend } from './testing/memoryBackend';
import { detail, expectSealed, runApprovalFlow, seedProject, type Call } from './testing/projectFlow';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const SONIA = { id: 'dddddddd-0000-4000-8000-000000000004', email: 'sonia@example.test' };
const HEDI = { id: 'eeeeeeee-0000-4000-8000-000000000005', email: 'hedi@example.test' };

let backend: MemoryBackend;
let call: Call;

beforeEach(() => {
  backend = new MemoryBackend();
  for (const [token, user] of [['alice', ALICE], ['bob', BOB], ['sonia', SONIA], ['hedi', HEDI]] as const) backend.addUser(token, user);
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

describe('client projects', () => {
  it('goes from a first version to production, refusing every shortcut (EF-03, EF-05, EF-06)', async () => {
    const seed = await seedProject(call, 'alice', 'atelier-a');
    await runApprovalFlow(call, 'alice', { token: 'sonia', email: SONIA.email }, seed);
  });

  it('keeps a project sealed from another workshop and from another project’s client (EF-04, EF-40)', async () => {
    const a = await seedProject(call, 'alice', 'atelier-a');
    const b = await seedProject(call, 'bob', 'atelier-b');
    await call('POST', `/v1/projects/${b.projectId}/guests`, 'bob', { email: HEDI.email });
    const shared = await call('POST', `/v1/projects/${a.projectId}/variants/${a.variantId}/versions`, 'alice', {});
    const versionId = versionSummarySchema.parse(await shared.json()).id;

    await expectSealed(call, 'bob', a, versionId);
    await expectSealed(call, 'hedi', a, versionId);
    // Bob désigne l'atelier d'Alice dans l'en-tête : refusé avant toute lecture.
    expect((await call('GET', '/v1/projects', 'bob', undefined, { [ORG_HEADER]: a.orgId })).status).toBe(403);
    const mine = listProjectsResponseSchema.parse(await (await call('GET', '/v1/projects', 'bob')).json());
    expect(mine.projects.map((project) => project.id)).toEqual([b.projectId]);
    expect((await detail(call, 'alice', a.projectId)).comments).toEqual([]);
  });

  it('shows the client nothing once the invitation has expired (EF-04)', async () => {
    const seed = await seedProject(call, 'alice', 'atelier-a');
    await call('POST', `/v1/projects/${seed.projectId}/guests`, 'alice', { email: SONIA.email });
    expect((await call('GET', `/v1/guest/projects/${seed.projectId}`, 'sonia')).status).toBe(200);
    backend.advance(31 * 24 * 3600 * 1000);
    expect((await call('GET', `/v1/guest/projects/${seed.projectId}`, 'sonia')).status).toBe(404);
  });

  it('never shows the client a draft, only the latest frozen version of each variant', async () => {
    const seed = await seedProject(call, 'alice', 'atelier-a');
    await call('POST', `/v1/projects/${seed.projectId}/guests`, 'alice', { email: SONIA.email });
    await call('POST', `/v1/projects/${seed.projectId}/variants`, 'alice', { label: 'Noyer', creationId: seed.creationId });
    await call('POST', `/v1/projects/${seed.projectId}/variants/${seed.variantId}/versions`, 'alice', {});
    const seen = guestProjectSchema.parse(await (await call('GET', `/v1/guest/projects/${seed.projectId}`, 'sonia')).json());
    expect(seen.variants.map((variant) => variant.label)).toEqual(['Chêne clair']);
    expect(seen.organization.name).toBe('Atelier atelier-a');
  });

  it('refuses a variant on a missing creation and a share of an empty creation', async () => {
    const seed = await seedProject(call, 'alice', 'atelier-a');
    expect((await call('POST', `/v1/projects/${seed.projectId}/variants`, 'alice', { label: 'Fantôme', creationId: 'c_absente' })).status).toBe(409);
    const empty = { schemaVersion: 1, id: 'c_vide', name: 'Vide', rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 1, updatedAt: 1 } };
    await call('PUT', '/v1/creations/c_vide', 'alice', { baseRevision: 0, document: empty });
    const added = await call('POST', `/v1/projects/${seed.projectId}/variants`, 'alice', { label: 'Vide', creationId: 'c_vide' });
    const variantId = (await detail(call, 'alice', seed.projectId)).variants[1]?.id ?? '';
    expect(added.status).toBe(201);
    const shared = await call('POST', `/v1/projects/${seed.projectId}/variants/${variantId}/versions`, 'alice', {});
    expect([shared.status, JSON.stringify(await shared.json()).includes('empty_document')]).toEqual([409, true]);
  });
});
