import { createRenderResponseSchema, listRendersResponseSchema, ORG_HEADER, renderSchema } from '@spacefit/contracts';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { MemoryBucket, signedFileStore } from '../src/files';
import { supabaseBackend } from '../src/supabaseBackend';
import { authOptions, orgFor, publishableKey, service, url } from './support';

/**
 * Rendus de bout en bout : vraie session Supabase, vraies fonctions de la base, stockage en
 * mémoire et rendu simulé (aucun calcul). Tourne uniquement sur le Supabase local
 * (`npm run test:integration`).
 */
const run = Date.now().toString(36);
const API = 'https://api.spacefit.test';
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]);

async function account(label: string): Promise<string> {
  const email = `${label}-${run}@spacefit.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const created = await service().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const session = await createClient(url, publishableKey, { auth: authOptions }).auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw session.error ?? new Error('no session');
  return session.data.session.access_token;
}

describe('photoreal renders on local Supabase', () => {
  const files = signedFileStore({ bucket: new MemoryBucket(), secret: 'integration-signing-secret', publicUrl: API });
  const app = createApp(supabaseBackend({ url, publishableKey }), { allowedOrigins: [], assets: { files, launcher: null }, renderer: 'mock' });
  let key = 0;
  const call = (method: string, path: string, token: string, orgId: string, body?: unknown): Promise<Response> =>
    Promise.resolve(
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, [ORG_HEADER]: orgId, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const shoot = async (token: string, orgId: string, label: string) => {
    key += 1;
    const reserved = await call('POST', '/v1/renders', token, orgId, {
      label,
      recipe: { ambiance: 'studio', angle: 'three_quarter', format: 'landscape' },
      dimensions: { width: 1.8, depth: 0.34, height: 2.1 },
      sizeBytes: GLB.byteLength,
      idempotencyKey: `it-rendu-${run}-${key}`,
    });
    if (reserved.status !== 201) return { status: reserved.status, render: null };
    const created = createRenderResponseSchema.parse(await reserved.json());
    await app.request(created.upload.url.slice(API.length), { method: 'PUT', headers: { ...created.upload.headers, 'content-length': String(GLB.byteLength) }, body: GLB });
    const started = await call('POST', `/v1/renders/${created.render.id}/start`, token, orgId);
    return { status: started.status, render: started.ok ? renderSchema.parse(await started.json()) : null };
  };
  const usage = async (token: string, orgId: string) => {
    const response = await call('GET', '/v1/renders', token, orgId);
    return response.ok ? listRendersResponseSchema.parse(await response.json()) : null;
  };

  it('counts a successful render, gives back a failed one, and keeps two workshops apart (EF-34)', async () => {
    const [alice, bob] = await Promise.all([account('p5r-alice'), account('p5r-bob')]);
    const [orgA, orgB] = await Promise.all([orgFor(alice, 'Atelier P5R A', `p5r-a-${run}`), orgFor(bob, 'Atelier P5R B', `p5r-b-${run}`)]);
    expect((await service().from('organizations').update({ render_limit: 1 }).eq('id', orgA)).error).toBeNull();

    const failed = await shoot(alice, orgA, 'Table en panne');
    expect(failed.render).toMatchObject({ state: 'failed', error: 'renderer_failed' });
    expect((await usage(alice, orgA))?.usage).toMatchObject({ limit: 1, used: 0 });

    const distorted = await shoot(alice, orgA, 'Buffet deforme');
    expect(distorted.render).toMatchObject({ state: 'failed', error: 'dimension_mismatch' });

    const done = await shoot(alice, orgA, 'Bibliothèque Trame');
    expect(done.render).toMatchObject({ state: 'succeeded', dimensions: { width: 1.8, depth: 0.34, height: 2.1 } });
    expect((await usage(alice, orgA))?.usage.used).toBe(1);
    expect((await shoot(alice, orgA, 'Une de trop')).status).toBe(403);

    expect((await usage(bob, orgB))?.renders).toEqual([]);
    expect(await usage(bob, orgA)).toBeNull();
    expect((await call('GET', `/v1/renders/${done.render?.id}/file`, bob, orgB)).status).toBe(404);
    expect((await call('GET', `/v1/renders/${done.render?.id}/file`, alice, orgA)).status).toBe(200);

    // Le coût réel est gardé par rendu, échec compris.
    const rows = await service().from('renders').select('state, cost_usd, compute_seconds').eq('org_id', orgA).order('created_at');
    expect((rows.data ?? []).map((row) => row.state)).toEqual(['failed', 'failed', 'succeeded']);
    expect(Number(rows.data?.[2]?.cost_usd)).toBeCloseTo(0.0032, 4);
  });
});
