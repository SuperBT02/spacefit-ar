import { assetFileResponseSchema, assetSchema, createAssetResponseSchema, listAssetsResponseSchema, organizationSchema, type JobPayload } from '@spacefit/contracts';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { MemoryBucket, signedFileStore } from '../src/files';
import type { JobLauncher, JobRequest } from '../src/jobs';
import { supabaseBackend } from '../src/supabaseBackend';

/**
 * Fichiers importés de bout en bout : vraie session Supabase, vraie RLS, vraies fonctions de la
 * base. Seuls le stockage (en mémoire) et le convertisseur (simulé) sont remplacés.
 * Tourne uniquement sur le Supabase local (`npm run test:integration`).
 */
declare const process: { env: Record<string, string | undefined> };

const url = process.env.SUPABASE_TEST_URL ?? '';
const publishableKey = process.env.SUPABASE_TEST_PUBLISHABLE_KEY ?? '';
const secretKey = process.env.SUPABASE_TEST_SECRET_KEY ?? '';
const API = 'http://api.test';

const run = Date.now().toString(36);
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

async function signUp(label: string): Promise<string> {
  const email = `${label}-${run}@spacefit.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const created = await createClient(url, secretKey, { auth }).auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const session = await createClient(url, publishableKey, { auth }).auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw session.error ?? new Error('no session');
  return session.data.session.access_token;
}

function setup(launcher: JobLauncher | 'mock') {
  const bucket = new MemoryBucket();
  const files = signedFileStore({ bucket, secret: 'integration-secret', publicUrl: API });
  const app = createApp(supabaseBackend({ url, publishableKey }), { allowedOrigins: [], assets: { files, launcher } });
  const call = (method: string, path: string, token?: string, body?: unknown): Promise<Response> =>
    Promise.resolve(
      app.request(path.replace(API, ''), {
        method,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const upload = async (token: string, name: string) => {
    const bytes = new Uint8Array(48).fill(3);
    const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', token, { name, sizeBytes: bytes.byteLength })).json());
    const sent = await app.request(created.upload.url.replace(API, ''), { method: 'PUT', headers: { 'content-length': String(bytes.byteLength) }, body: bytes });
    expect(sent.status).toBe(204);
    return assetSchema.parse(await (await call('POST', `/v1/assets/${created.asset.id}/uploaded`, token)).json());
  };
  return { bucket, files, call, upload };
}

async function workshop(call: ReturnType<typeof setup>['call'], label: string): Promise<{ token: string; orgId: string }> {
  const token = await signUp(label);
  const created = await call('POST', '/v1/organizations', token, { name: `Atelier ${label}`, slug: `${label}-${run}` });
  return { token, orgId: organizationSchema.parse(await created.json()).id };
}

const confirmMm = { scale: { mode: 'unit', unit: 'mm' }, front: 'front', furnitureKind: 'buffet' };

describe('imported files on local Supabase', () => {
  it('goes from upload to a ready model, with keys computed by the database (EF-21, EF-22, EF-24)', async () => {
    const { bucket, call, upload } = setup('mock');
    const alice = await workshop(call, 'p3-flow');

    const analysed = await upload(alice.token, 'buffet.step');
    expect(analysed.status).toBe('needs_confirmation');
    expect(analysed.sha256).toMatch(/^[0-9a-f]{64}$/);

    const ready = assetSchema.parse(await (await call('POST', `/v1/assets/${analysed.id}/confirm`, alice.token, confirmMm)).json());
    expect(ready.status).toBe('ready');
    expect(ready.dimensions).toEqual({ width: 1.6, depth: 0.45, height: 0.8 });
    expect(ready.unitScale).toBe(0.001);
    expect((await call('POST', `/v1/assets/${analysed.id}/confirm`, alice.token, confirmMm)).status).toBe(409);

    // La clé rendue par la base est celle où l'API a écrit : le lien signé sert bien le modèle.
    expect([...bucket.objects.keys()].sort()).toEqual(
      ['mobile.glb', 'original.step', 'preview.glb', 'web.glb'].map((file) => `org/${alice.orgId}/assets/${analysed.id}/${file}`),
    );
    const link = assetFileResponseSchema.parse(await (await call('GET', `/v1/assets/${analysed.id}/files/web`, alice.token)).json());
    expect((await call('GET', link.url)).status).toBe(200);
    const original = assetFileResponseSchema.parse(await (await call('GET', `/v1/assets/${analysed.id}/files/original`, alice.token)).json());
    expect(original.sha256).toBe(analysed.sha256);

    const listed = listAssetsResponseSchema.parse(await (await call('GET', '/v1/assets', alice.token)).json());
    expect(listed.usage).toEqual({ used: 1, limit: 50 });

    const refused = await upload(alice.token, 'console-hors-tolerance.stl');
    const rejected = assetSchema.parse(await (await call('POST', `/v1/assets/${refused.id}/confirm`, alice.token, confirmMm)).json());
    expect([rejected.status, rejected.rejection]).toEqual(['rejected', 'out_of_tolerance']);
    expect(listAssetsResponseSchema.parse(await (await call('GET', '/v1/assets', alice.token)).json()).usage.used).toBe(1);
  });

  it('keeps files, jobs and quota sealed from another workshop, even around the API (EF-40)', async () => {
    const requests: JobRequest[] = [];
    const { call, upload } = setup({ launch: async (request) => (requests.push(request), true) });
    const [alice, bob] = await Promise.all([workshop(call, 'p3-alice'), workshop(call, 'p3-bob')]);
    const asset = await upload(alice.token, 'buffet.step');
    const job = requests.at(-1)?.payload as JobPayload;

    for (const [method, path, body] of [
      ['GET', `/v1/assets/${asset.id}`, undefined],
      ['GET', `/v1/assets/${asset.id}/files/original`, undefined],
      ['POST', `/v1/assets/${asset.id}/uploaded`, undefined],
      ['POST', `/v1/assets/${asset.id}/confirm`, confirmMm],
    ] as const) {
      expect((await call(method, path, bob.token, body)).status, `${method} ${path}`).toBe(404);
    }
    expect(listAssetsResponseSchema.parse(await (await call('GET', '/v1/assets', bob.token)).json()).assets).toEqual([]);

    // En contournant l'API avec la session de Bob : la base ne montre ni n'accepte rien.
    const direct = createClient(url, publishableKey, { auth, global: { headers: { Authorization: `Bearer ${bob.token}` } } });
    expect((await direct.from('assets').select('id')).data).toEqual([]);
    expect((await direct.from('jobs').select('id')).data).toEqual([]);
    expect((await direct.from('jobs').select('callback_hash')).error).not.toBeNull();
    expect((await direct.from('assets').insert({ org_id: bob.orgId, name: 'x.step', format: 'step', size_bytes: 1, original_key: 'org/x' })).error).not.toBeNull();
    expect((await direct.from('assets').update({ status: 'ready' }).eq('id', asset.id)).error).not.toBeNull();
    expect((await direct.rpc('asset_detail', { target_org: alice.orgId, target_asset: asset.id })).data).toBeNull();

    // Sans session, seul le secret du job ouvre `job_report` ; il ne sert qu'une fois.
    const anonymous = createClient(url, publishableKey, { auth });
    expect((await anonymous.from('assets').select('id')).error).not.toBeNull();
    expect((await anonymous.rpc('job_report', { target_job: job.jobId, secret: 'faux', succeeded: true, result: {} })).error?.code).toBe('SF404');
    expect((await anonymous.rpc('job_report', { target_job: job.jobId, secret: job.callbackSecret, succeeded: false, result: { reason: 'failed' } })).data).toBe('recorded');
    expect((await anonymous.rpc('job_report', { target_job: job.jobId, secret: job.callbackSecret, succeeded: true, result: {} })).data).toBe('duplicate');
    expect(assetSchema.parse(await (await call('GET', `/v1/assets/${asset.id}`, alice.token)).json()).status).toBe('failed');
  });
});
