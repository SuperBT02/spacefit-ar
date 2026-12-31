import { aiBudgetSchema, adminCreateOrganizationResponseSchema, adminLogResponseSchema, adminOverviewSchema, adminUsageResponseSchema, meResponseSchema } from '@spacefit/contracts';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { supabaseBackend } from '../src/supabaseBackend';
import { authOptions, publishableKey, service, url, userIdOf } from './support';

/**
 * Espace admin de bout en bout : vraie session Supabase, vraie deuxième preuve (TOTP), vraies
 * fonctions de la base. Tourne uniquement sur le Supabase local (`npm run test:integration`).
 */
const run = Date.now().toString(36);

/** Code TOTP (RFC 6238, SHA-1, 6 chiffres, pas de 30 s) pour une clé en base32. */
async function totp(secret: string, at = Date.now()): Promise<string> {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const key = new Uint8Array(Math.floor(bits.length / 8)).map((_, index) => parseInt(bits.slice(index * 8, index * 8 + 8), 2));
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setUint32(4, Math.floor(at / 30_000));
  const hmacKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counter));
  const offset = (digest[19] ?? 0) & 0xf;
  const value = (((digest[offset] ?? 0) & 0x7f) << 24) | ((digest[offset + 1] ?? 0) << 16) | ((digest[offset + 2] ?? 0) << 8) | (digest[offset + 3] ?? 0);
  return String(value % 1_000_000).padStart(6, '0');
}

async function account(label: string) {
  const email = `${label}-${run}@spacefit.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const created = await service().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const client = createClient(url, publishableKey, { auth: authOptions });
  const session = await client.auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw session.error ?? new Error('no session');
  return { email, client, token: session.data.session.access_token };
}

describe('admin area on local Supabase', () => {
  const app = createApp(supabaseBackend({ url, publishableKey }), { allowedOrigins: [] });
  const call = (method: string, path: string, token: string, body?: unknown): Promise<Response> =>
    Promise.resolve(
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  it('creates no account for an unknown address', async () => {
    const stranger = createClient(url, publishableKey, { auth: authOptions });
    const attempt = await stranger.auth.signInWithOtp({ email: `inconnu-${run}@spacefit.test`, options: { shouldCreateUser: true } });
    expect(attempt.error?.message).toMatch(/signup_closed/);
  });

  it('lets only the administrator in, and only with a second proof', async () => {
    const [admin, artisan] = await Promise.all([account('p4-admin'), account('p4-artisan')]);
    const registered = await service().from('platform_admins').insert({ user_id: userIdOf(admin.token) });
    expect(registered.error).toBeNull();

    // Un artisan : rien. L'administrateur avec sa seule connexion : rien non plus.
    expect((await call('GET', '/v1/admin/overview', artisan.token)).status).toBe(404);
    expect(meResponseSchema.parse(await (await call('GET', '/v1/me', artisan.token)).json()).admin).toBe('none');
    expect(meResponseSchema.parse(await (await call('GET', '/v1/me', admin.token)).json()).admin).toBe('needs_second_factor');
    expect((await call('GET', '/v1/admin/overview', admin.token)).status).toBe(404);
    expect((await call('POST', '/v1/admin/organizations', admin.token, { name: 'Pirate', slug: `pirate-${run}`, ownerEmail: 'x@example.test', activate: true })).status).toBe(404);

    // Deuxième preuve : l'application d'authentification est associée, son code élève la session.
    const enrolled = await admin.client.auth.mfa.enroll({ factorType: 'totp' });
    if (enrolled.error) throw enrolled.error;
    const verified = await admin.client.auth.mfa.challengeAndVerify({ factorId: enrolled.data.id, code: await totp(enrolled.data.totp.secret) });
    if (verified.error) throw verified.error;
    const strong = verified.data.access_token;

    expect(meResponseSchema.parse(await (await call('GET', '/v1/me', strong)).json()).admin).toBe('ok');
    expect(adminOverviewSchema.parse(await (await call('GET', '/v1/admin/overview', strong)).json()).series).toHaveLength(30);

    // Il crée un atelier pour l'artisan, en attente, puis l'active.
    const created = await call('POST', '/v1/admin/organizations', strong, { name: 'Atelier P4', slug: `p4-${run}`, ownerEmail: artisan.email, activate: false });
    expect(created.status).toBe(201);
    const orgId = adminCreateOrganizationResponseSchema.parse(await created.json()).organization.id;
    const waiting = meResponseSchema.parse(await (await call('GET', '/v1/me', artisan.token)).json());
    expect(waiting.organizations).toMatchObject([{ id: orgId, role: 'owner', status: 'pending' }]);
    expect((await call('GET', '/v1/creations', artisan.token)).status).toBe(403);

    expect((await call('POST', `/v1/admin/organizations/${orgId}/status`, strong, { status: 'active' })).status).toBe(200);
    expect((await call('GET', '/v1/creations', artisan.token)).status).toBe(200);
    expect((await call('POST', '/v1/activity', artisan.token, { kind: 'sign_in' })).status).toBe(204);

    const usage = adminUsageResponseSchema.parse(await (await call('GET', '/v1/admin/usage?period=day', strong)).json());
    expect(usage.organizations.find((row) => row.orgId === orgId)?.signIns).toBe(1);
    expect(usage.users.find((row) => row.orgId === orgId)?.email).toBe(artisan.email);

    // En contournant l'API, avec la session de l'artisan : aucune fonction admin ne répond.
    const direct = createClient(url, publishableKey, { auth: authOptions, global: { headers: { Authorization: `Bearer ${artisan.token}` } } });
    expect((await direct.rpc('admin_organizations')).error?.code).toBe('SF404');
    expect((await direct.rpc('admin_set_limits', { target_org: orgId, conversions: 9999, storage_bytes: 1, showcase: 1, projects: 1 })).error?.code).toBe('SF404');
    expect((await direct.from('admin_audit_log').select('*')).error?.code).toBe('42501');
    expect((await direct.from('organizations').update({ status: 'active', conversion_limit: 9999 }).eq('id', orgId)).error?.code).toBe('42501');

    // Phase 5 : dépense réelle et limites de l'assistant, lues et réglées par l'administrateur seulement.
    const budget = aiBudgetSchema.parse(await (await call('GET', '/v1/admin/ai', strong)).json());
    expect(budget.organizations.find((row) => row.id === orgId)).toMatchObject({ assistantLimit: 50, renderLimit: 20, assistantUsed: 0 });
    expect((await call('GET', '/v1/admin/ai', artisan.token)).status).toBe(404);
    expect(await (await call('PUT', `/v1/admin/organizations/${orgId}/ai-limits`, strong, { assistant: 10, renders: 5 })).json()).toEqual({ assistant: 10, renders: 5 });
    expect((await direct.rpc('admin_set_ai_limits', { target_org: orgId, assistant: 9999, renders: 9999 })).error?.code).toBe('SF404');
    expect((await direct.rpc('admin_set_ai_ceiling', { ceiling_usd: 9999, why: 'plus de budget' })).error?.code).toBe('SF404');
    const sameCeiling = await call('PUT', '/v1/admin/ai/ceiling', strong, { ceilingUsd: budget.ceilingUsd, reason: 'Vérification du test' });
    expect(aiBudgetSchema.parse(await sameCeiling.json()).ceilingUsd).toBe(budget.ceilingUsd);

    // Suspension : l'atelier est gelé, et tout figure au journal.
    expect((await call('POST', `/v1/admin/organizations/${orgId}/status`, strong, { status: 'suspended', reason: 'Fin du test' })).status).toBe(200);
    expect((await call('GET', '/v1/creations', artisan.token)).status).toBe(403);
    const log = adminLogResponseSchema.parse(await (await call('GET', '/v1/admin/log?kind=account', strong)).json());
    expect(log.lines.filter((line) => line.orgId === orgId).map((line) => line.detail)).toEqual(
      expect.arrayContaining([expect.stringContaining('en attente'), 'Atelier activé.', 'Atelier suspendu.']),
    );
  });
});
