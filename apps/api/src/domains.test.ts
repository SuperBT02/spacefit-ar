import { domainCheckSchema, publicShowcaseSchema, workshopDomainResponseSchema } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { checkDomain } from './domainRoutes';
import { MemoryBackend } from './testing/memoryBackend';

const ADMIN = { id: '99999999-0000-4000-8000-000000000009', email: 'admin@spacefit.test' };
const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const TARGET = 'domaines.spacefit.example';

let backend: MemoryBackend;
let app: ReturnType<typeof createApp>;
let dns: Record<string, string | null | Error>;
let orgA = '';

function call(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

beforeEach(() => {
  backend = new MemoryBackend();
  for (const [token, user] of [['admin', ADMIN], ['alice', ALICE], ['bob', BOB]] as const) backend.addUser(token, user);
  backend.admins.set('admin', 'ok');
  orgA = backend.seedOrganization(ALICE, 'Atelier A', 'atelier-a');
  backend.seedOrganization(BOB, 'Atelier B', 'atelier-b');
  dns = {};
  app = createApp(backend, {
    allowedOrigins: [],
    domains: {
      baseDomain: 'spacefit.example',
      cnameTarget: TARGET,
      resolveCname: async (hostname) => {
        const answer = dns[hostname] ?? null;
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  });
});

describe('workshop address (EF-42)', () => {
  it('keeps the subdomain working whatever happens to the custom domain', async () => {
    const showcase = async () => (await call('GET', '/public/showcases/atelier-a')).status;
    expect(await showcase()).toBe(200);

    // Sans accord de l'administrateur : pas de domaine propre.
    const early = await call('PUT', '/v1/workshop/domain', 'alice', { hostname: 'meubles.atelier-a.tn' });
    expect(await early.json()).toMatchObject({ error: { code: 'domain_not_allowed' } });
    expect((await call('POST', `/v1/admin/organizations/${orgA}/domain`, 'admin', { allowed: true })).status).toBe(200);

    const asked = workshopDomainResponseSchema.parse(await (await call('PUT', '/v1/workshop/domain', 'alice', { hostname: ' Meubles.Atelier-A.tn ' })).json());
    expect(asked).toMatchObject({ slug: 'atelier-a', baseDomain: 'spacefit.example', cnameTarget: TARGET, domain: { hostname: 'meubles.atelier-a.tn', status: 'pending' } });

    // DNS absent, puis mal réglé, puis service DNS muet : le domaine attend, le sous-domaine répond.
    const check = async () => domainCheckSchema.parse(await (await call('POST', '/v1/workshop/domain/check', 'alice')).json()).status;
    expect(await check()).toBe('missing');
    dns['meubles.atelier-a.tn'] = 'ailleurs.example.net';
    expect(await check()).toBe('wrong');
    dns['meubles.atelier-a.tn'] = new Error('timeout');
    expect(await check()).toBe('unreachable');
    expect((await call('GET', '/public/hosts/meubles.atelier-a.tn')).status).toBe(404);
    expect(await showcase()).toBe(200);

    // DNS correct : l'administrateur met le domaine en service. Le sous-domaine reste valable.
    dns['meubles.atelier-a.tn'] = TARGET;
    expect(await check()).toBe('ok');
    expect((await call('GET', '/public/hosts/meubles.atelier-a.tn')).status).toBe(404);
    expect((await call('POST', `/v1/admin/organizations/${orgA}/domain`, 'admin', { status: 'active' })).status).toBe(200);
    expect(await (await call('GET', '/public/hosts/meubles.atelier-a.tn')).json()).toEqual({ slug: 'atelier-a' });
    expect(publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-a')).json()).slug).toBe('atelier-a');

    // Changer de nom remet la demande en attente ; retirer le domaine ne touche pas au sous-domaine.
    const renamed = workshopDomainResponseSchema.parse(await (await call('PUT', '/v1/workshop/domain', 'alice', { hostname: 'www.atelier-a.tn' })).json());
    expect(renamed.domain?.status).toBe('pending');
    expect((await call('PUT', '/v1/workshop/domain', 'alice', { hostname: null })).status).toBe(200);
    expect(await showcase()).toBe(200);
  });

  it('never lets a workshop put its own domain in service, nor take a name already used', async () => {
    await call('POST', `/v1/admin/organizations/${orgA}/domain`, 'admin', { allowed: true });
    await call('PUT', '/v1/workshop/domain', 'alice', { hostname: 'meubles.atelier-a.tn' });
    expect((await call('POST', `/v1/admin/organizations/${orgA}/domain`, 'alice', { status: 'active' })).status).toBe(404);
    expect((await call('GET', `/v1/admin/organizations/${orgA}/domain`, 'alice')).status).toBe(404);

    const orgB = [...backend.organizations.values()].find((org) => org.slug === 'atelier-b')?.id ?? '';
    await call('POST', `/v1/admin/organizations/${orgB}/domain`, 'admin', { allowed: true });
    const taken = await call('PUT', '/v1/workshop/domain', 'bob', { hostname: 'meubles.atelier-a.tn' });
    expect(await taken.json()).toMatchObject({ error: { code: 'domain_taken' } });
  });

  it('refuses a malformed name and a name under the platform’s own domain', async () => {
    await call('POST', `/v1/admin/organizations/${orgA}/domain`, 'admin', { allowed: true });
    for (const hostname of ['pas un domaine', 'localhost', 'https://exemple.tn', 'atelier-b.spacefit.example', 'spacefit.example']) {
      expect((await call('PUT', '/v1/workshop/domain', 'alice', { hostname })).status).toBe(400);
    }
    expect((await call('GET', '/public/hosts/pas%20un%20domaine')).status).toBe(404);
  });

  it('reads the DNS without deciding anything when no target is set', async () => {
    expect(await checkDomain('meubles.atelier-a.tn', undefined, async () => TARGET)).toMatchObject({ status: 'not_configured', expected: null });
    expect(await checkDomain('meubles.atelier-a.tn', `${TARGET}.`, async () => TARGET)).toMatchObject({ status: 'ok' });
  });
});
