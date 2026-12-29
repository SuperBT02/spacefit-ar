import {
  adminCreateOrganizationResponseSchema,
  adminContentSchema,
  adminLogResponseSchema,
  adminOrganizationDetailSchema,
  adminUsageResponseSchema,
  contentAccessLogResponseSchema,
  meResponseSchema,
} from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { periodBounds } from './adminRoutes';
import { createApp } from './app';
import type { WorkshopReady } from './mailer';
import { MemoryBackend } from './testing/memoryBackend';

const ADMIN = { id: '99999999-0000-4000-8000-000000000009', email: 'admin@spacefit.test' };
const DAVE = { id: 'dddddddd-0000-4000-8000-000000000004', email: 'dave@atelier-d.test' };
const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };

let backend: MemoryBackend;
let app: ReturnType<typeof createApp>;
let mails: WorkshopReady[];

function call(method: string, path: string, token: string, body?: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

const NEW_WORKSHOP = { name: 'Atelier D', slug: 'atelier-d', ownerEmail: 'Dave@Atelier-D.test', activate: false };

async function createWorkshop(body: Record<string, unknown> = NEW_WORKSHOP): Promise<string> {
  const response = await call('POST', '/v1/admin/organizations', 'admin', body);
  expect(response.status).toBe(201);
  return adminCreateOrganizationResponseSchema.parse(await response.json()).organization.id;
}

beforeEach(() => {
  backend = new MemoryBackend();
  backend.addUser('admin', ADMIN);
  backend.addUser('admin-one-proof', ADMIN);
  backend.addUser('dave', DAVE);
  backend.addUser('alice', ALICE);
  backend.admins.set('admin', 'ok');
  backend.admins.set('admin-one-proof', 'needs_second_factor');
  mails = [];
  app = createApp(backend, {
    allowedOrigins: [],
    webUrl: 'https://app.example.test/',
    now: () => new Date('2026-12-29T10:00:00Z'),
    mailer: {
      sendInvitation: async () => 'skipped',
      sendQuoteNotice: async () => 'skipped',
      sendQuoteReply: async () => 'skipped',
      sendWorkshopReady: async (message) => {
        mails.push(message);
        return 'sent';
      },
    },
  });
});

describe('admin area (EF-44)', () => {
  it('answers "not found" to anyone but the administrator with both proofs', async () => {
    for (const token of ['alice', 'admin-one-proof']) {
      expect((await call('GET', '/v1/admin/overview', token)).status).toBe(404);
      expect((await call('GET', '/v1/admin/organizations', token)).status).toBe(404);
      expect((await call('GET', '/v1/admin/usage?period=week', token)).status).toBe(404);
      expect((await call('GET', '/v1/admin/log', token)).status).toBe(404);
      expect((await call('POST', '/v1/admin/organizations', token, { ...NEW_WORKSHOP, activate: true })).status).toBe(404);
    }
    expect(backend.organizations.size).toBe(0);
  });

  it('tells each account where it stands', async () => {
    const status = async (token: string) => meResponseSchema.parse(await (await call('GET', '/v1/me', token)).json()).admin;
    expect(await status('alice')).toBe('none');
    expect(await status('admin-one-proof')).toBe('needs_second_factor');
    expect(await status('admin')).toBe('ok');
  });

  it('creates a pending workshop, then activates it and tells its owner', async () => {
    const orgId = await createWorkshop();
    expect(mails).toHaveLength(0);

    // Le propriétaire invité est rattaché à sa première connexion, mais ne peut encore rien faire.
    const me = meResponseSchema.parse(await (await call('GET', '/v1/me', 'dave')).json());
    expect(me.organizations).toMatchObject([{ id: orgId, role: 'owner', status: 'pending' }]);
    const blocked = await call('GET', '/v1/creations', 'dave');
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ error: { code: 'organization_inactive' } });

    const activated = await call('POST', `/v1/admin/organizations/${orgId}/status`, 'admin', { status: 'active' });
    expect(adminCreateOrganizationResponseSchema.parse(await activated.json())).toMatchObject({ organization: { status: 'active' }, mail: 'sent' });
    expect(mails).toMatchObject([{ to: 'dave@atelier-d.test', link: 'https://app.example.test/#/connexion?e=dave%40atelier-d.test' }]);
    expect((await call('GET', '/v1/creations', 'dave')).status).toBe(200);
  });

  it('refuses an address already taken and an invalid request', async () => {
    await createWorkshop();
    const taken = await call('POST', '/v1/admin/organizations', 'admin', { ...NEW_WORKSHOP, ownerEmail: 'autre@example.test' });
    expect(taken.status).toBe(409);
    expect((await call('POST', '/v1/admin/organizations', 'admin', { ...NEW_WORKSHOP, slug: 'Pas Bon' })).status).toBe(400);
    expect((await call('POST', '/v1/admin/organizations', 'admin', { ...NEW_WORKSHOP, slug: 'autre', ownerEmail: 'pas-une-adresse' })).status).toBe(400);
  });

  it('suspends with a reason: the workshop is frozen, nothing is deleted', async () => {
    const orgId = await createWorkshop({ ...NEW_WORKSHOP, activate: true });
    await call('GET', '/v1/me', 'dave');
    expect((await call('GET', '/v1/creations', 'dave')).status).toBe(200);

    const noReason = await call('POST', `/v1/admin/organizations/${orgId}/status`, 'admin', { status: 'suspended' });
    expect(await noReason.json()).toMatchObject({ error: { code: 'reason_required' } });
    expect((await call('POST', `/v1/admin/organizations/${orgId}/status`, 'admin', { status: 'suspended', reason: 'Test terminé' })).status).toBe(200);
    expect((await call('GET', '/v1/creations', 'dave')).status).toBe(403);

    expect((await call('POST', `/v1/admin/organizations/${orgId}/status`, 'admin', { status: 'active' })).status).toBe(200);
    expect((await call('GET', '/v1/creations', 'dave')).status).toBe(200);
    // Une réactivation n'est pas une première activation : pas de second e-mail de bienvenue.
    expect(mails).toHaveLength(1);
  });

  it('sets limits by hand and enforces them', async () => {
    const orgId = await createWorkshop({ ...NEW_WORKSHOP, activate: true, limits: { conversions: 5, storageBytes: 1000, showcase: 2, projects: 1 } });
    await call('GET', '/v1/me', 'dave');
    const project = { title: 'Buffet', clientName: 'Sonia' };
    expect((await call('POST', '/v1/projects', 'dave', project)).status).toBe(201);
    const refused = await call('POST', '/v1/projects', 'dave', project);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: 'limit_reached' } });

    const raised = await call('PUT', `/v1/admin/organizations/${orgId}/limits`, 'admin', { conversions: 5, storageBytes: 1000, showcase: 2, projects: 2 });
    expect(raised.status).toBe(200);
    expect((await call('POST', '/v1/projects', 'dave', project)).status).toBe(201);
    expect((await call('PUT', `/v1/admin/organizations/${orgId}/limits`, 'admin', { conversions: -1, storageBytes: 0, showcase: 0, projects: 0 })).status).toBe(400);
  });

  it('opens a workshop’s content only with a reason, read-only, and logs it for its owner', async () => {
    const orgId = await createWorkshop({ ...NEW_WORKSHOP, activate: true });
    await call('GET', '/v1/me', 'dave');
    expect((await call('GET', `/v1/admin/organizations/${orgId}/content`, 'admin')).status).toBe(404);
    const noReason = await call('POST', `/v1/admin/organizations/${orgId}/content`, 'admin', { reason: 'vu' });
    expect(await noReason.json()).toMatchObject({ error: { code: 'reason_required' } });

    const opened = await call('POST', `/v1/admin/organizations/${orgId}/content`, 'admin', { reason: 'Aide demandée : conversion refusée' });
    expect(adminContentSchema.parse(await opened.json()).creations).toEqual([]);
    const detail = adminOrganizationDetailSchema.parse(await (await call('GET', `/v1/admin/organizations/${orgId}`, 'admin')).json());
    expect(detail.contentAccessUntil).not.toBeNull();

    const seen = contentAccessLogResponseSchema.parse(await (await call('GET', '/v1/workshop/content-access', 'dave')).json());
    expect(seen.lines).toMatchObject([{ reason: 'Aide demandée : conversion refusée' }]);

    // 31 minutes plus tard, l'accès est refermé.
    backend.advance(31 * 60_000);
    expect((await call('GET', `/v1/admin/organizations/${orgId}/content`, 'admin')).status).toBe(404);

    const log = adminLogResponseSchema.parse(await (await call('GET', '/v1/admin/log?kind=content_access', 'admin')).json());
    expect(log.lines).toHaveLength(1);
    expect((await call('GET', '/v1/admin/log?kind=nimporte', 'admin')).status).toBe(400);
  });

  it('counts declared sign-ins per workshop and per user, biggest first', async () => {
    await createWorkshop({ ...NEW_WORKSHOP, activate: true });
    await call('GET', '/v1/me', 'dave');
    expect((await call('POST', '/v1/activity', 'dave', { kind: 'sign_in' })).status).toBe(204);
    expect((await call('POST', '/v1/activity', 'dave', { kind: 'download_bytes' })).status).toBe(400);
    const usage = adminUsageResponseSchema.parse(await (await call('GET', '/v1/admin/usage?period=week', 'admin')).json());
    expect(usage).toMatchObject({ period: 'week', from: '2026-12-28', to: '2027-01-03' });
    expect(usage.organizations).toMatchObject([{ orgName: 'Atelier D', signIns: 1 }]);
    expect(usage.users).toMatchObject([{ email: 'dave@atelier-d.test', signIns: 1 }]);
    expect((await call('GET', '/v1/admin/usage?period=year', 'admin')).status).toBe(400);
  });
});

describe('usage periods', () => {
  const today = new Date('2026-12-29T23:30:00Z');
  it('covers the day, the Monday-to-Sunday week and the month', () => {
    expect(periodBounds('day', today)).toEqual({ from: '2026-12-29', to: '2026-12-29' });
    expect(periodBounds('week', today)).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(periodBounds('month', today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('steps back by whole periods', () => {
    expect(periodBounds('day', today, 1)).toEqual({ from: '2026-12-28', to: '2026-12-28' });
    expect(periodBounds('week', today, 1)).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(periodBounds('month', today, 10)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});
