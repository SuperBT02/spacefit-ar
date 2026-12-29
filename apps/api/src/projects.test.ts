import { guestProjectSchema, inviteGuestResponseSchema, listProjectsResponseSchema, MAX_GUESTS_PER_PROJECT, ORG_HEADER, versionSummarySchema } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Invitation } from './mailer';
import { MemoryBackend } from './testing/memoryBackend';
import { detail, expectSealed, runApprovalFlow, seedProject, type Call } from './testing/projectFlow';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const SONIA = { id: 'dddddddd-0000-4000-8000-000000000004', email: 'sonia@example.test' };
const HEDI = { id: 'eeeeeeee-0000-4000-8000-000000000005', email: 'hedi@example.test' };

let backend: MemoryBackend;
let call: Call;
let sent: Invitation[];

/** Atelier actif du porteur du jeton, posé dans la base d'essai. */
function org(token: string, slug: string): string {
  const owner = backend.users.get(token);
  if (!owner) throw new Error(`unknown token ${token}`);
  return backend.seedOrganization(owner, `Atelier ${slug}`, slug);
}

beforeEach(() => {
  backend = new MemoryBackend();
  for (const [token, user] of [['alice', ALICE], ['bob', BOB], ['sonia', SONIA], ['hedi', HEDI]] as const) backend.addUser(token, user);
  sent = [];
  const mailer = {
    sendInvitation: async (invitation: Invitation) => {
      sent.push(invitation);
      return invitation.to.startsWith('refuse') ? ('failed' as const) : ('sent' as const);
    },
    sendWorkshopReady: async () => 'skipped' as const,
    sendQuoteNotice: async () => 'skipped' as const,
    sendQuoteReply: async () => 'skipped' as const,
  };
  const app = createApp(backend, { allowedOrigins: [], mailer, webUrl: 'https://app.example.test/' });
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
    const seed = await seedProject(call, 'alice', org('alice', 'atelier-a'));
    await runApprovalFlow(call, 'alice', { token: 'sonia', email: SONIA.email }, seed);
  });

  it('keeps a project sealed from another workshop and from another project’s client (EF-04, EF-40)', async () => {
    const a = await seedProject(call, 'alice', org('alice', 'atelier-a'));
    const b = await seedProject(call, 'bob', org('bob', 'atelier-b'));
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
    const seed = await seedProject(call, 'alice', org('alice', 'atelier-a'));
    await call('POST', `/v1/projects/${seed.projectId}/guests`, 'alice', { email: SONIA.email });
    expect((await call('GET', `/v1/guest/projects/${seed.projectId}`, 'sonia')).status).toBe(200);
    backend.advance(31 * 24 * 3600 * 1000);
    expect((await call('GET', `/v1/guest/projects/${seed.projectId}`, 'sonia')).status).toBe(404);
  });

  it('never shows the client a draft, only the latest frozen version of each variant', async () => {
    const seed = await seedProject(call, 'alice', org('alice', 'atelier-a'));
    await call('POST', `/v1/projects/${seed.projectId}/guests`, 'alice', { email: SONIA.email });
    await call('POST', `/v1/projects/${seed.projectId}/variants`, 'alice', { label: 'Noyer', creationId: seed.creationId });
    await call('POST', `/v1/projects/${seed.projectId}/variants/${seed.variantId}/versions`, 'alice', {});
    const seen = guestProjectSchema.parse(await (await call('GET', `/v1/guest/projects/${seed.projectId}`, 'sonia')).json());
    expect(seen.variants.map((variant) => variant.label)).toEqual(['Chêne clair']);
    expect(seen.organization.name).toBe('Atelier atelier-a');
  });

  it('e-mails the invitation with a link built by the API, and says when it could not', async () => {
    const seed = await seedProject(call, 'alice', org('alice', 'atelier-a'));
    const base = `/v1/projects/${seed.projectId}/guests`;
    const invited = await call('POST', base, 'alice', { email: 'Sonia@Example.test', name: 'Sonia', link: 'https://piege.example/' });
    expect(inviteGuestResponseSchema.parse(await invited.json()).invitation).toBe('sent');
    expect(sent[0]).toMatchObject({ to: 'sonia@example.test', workshop: 'Atelier atelier-a', projectTitle: 'Bibliothèque du salon' });
    expect(sent[0]?.link).toBe(`https://app.example.test/#/client/${seed.projectId}?e=sonia%40example.test`);
    // Le service refuse : l'invitation reste enregistrée, l'artisan est prévenu.
    const refused = await call('POST', base, 'alice', { email: 'refuse@example.test' });
    expect([refused.status, inviteGuestResponseSchema.parse(await refused.json()).invitation]).toEqual([201, 'failed']);
    expect((await detail(call, 'alice', seed.projectId)).guests).toHaveLength(2);
    // Un autre atelier ne fait partir aucun e-mail au nom de celui-ci.
    await seedProject(call, 'bob', org('bob', 'atelier-b'));
    expect((await call('POST', base, 'bob', { email: 'cible@example.test' })).status).toBe(404);
    expect(sent).toHaveLength(2);
  });

  it('caps the number of guests of a project, since each invitation sends an e-mail', async () => {
    const seed = await seedProject(call, 'alice', org('alice', 'atelier-a'));
    const base = `/v1/projects/${seed.projectId}/guests`;
    for (let index = 0; index < MAX_GUESTS_PER_PROJECT; index += 1) expect((await call('POST', base, 'alice', { email: `invite${index}@example.test` })).status).toBe(201);
    expect((await call('POST', base, 'alice', { email: 'de-trop@example.test' })).status).toBe(403);
    // Réinviter une adresse déjà invitée reste possible (prolongation).
    expect((await call('POST', base, 'alice', { email: 'invite0@example.test' })).status).toBe(201);
  });

  it('refuses a variant on a missing creation and a share of an empty creation', async () => {
    const seed = await seedProject(call, 'alice', org('alice', 'atelier-a'));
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
