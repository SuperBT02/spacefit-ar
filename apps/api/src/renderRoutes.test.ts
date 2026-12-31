import { createRenderResponseSchema, listRendersResponseSchema, ORG_HEADER, renderFileResponseSchema, renderSchema, type RenderJobPayload } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { MemoryBucket, signedFileStore, type FileStore } from './files';
import type { RenderLauncher } from './renderRoutes';
import { MemoryBackend } from './testing/memoryBackend';

const API = 'https://api.spacefit.test';
const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]);

let backend: MemoryBackend;
let bucket: MemoryBucket;
let files: FileStore;
let orgA: string;
let app: ReturnType<typeof createApp>;
let key = 0;

function build(renderer: RenderLauncher | 'mock' | null = 'mock'): void {
  app = createApp(backend, { allowedOrigins: [], assets: { files, launcher: null }, ...(renderer ? { renderer } : {}) });
}

async function call(method: string, path: string, token: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return app.request(path.startsWith('http') ? path.slice(API.length) : path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const request = (label = 'Bibliothèque Trame') => {
  key += 1;
  return {
    label,
    recipe: { ambiance: 'studio', angle: 'three_quarter', format: 'landscape' },
    dimensions: { width: 1.8, depth: 0.34, height: 2.1 },
    sizeBytes: GLB.byteLength,
    idempotencyKey: `rendu-${String(key).padStart(4, '0')}`,
  };
};

async function reserve(token: string, label?: string, headers: Record<string, string> = {}) {
  const response = await call('POST', '/v1/renders', token, request(label), headers);
  const body: unknown = await response.json();
  return { status: response.status, created: response.status === 201 ? createRenderResponseSchema.parse(body) : null, code: (body as { error?: { code?: string } }).error?.code };
}

async function upload(url: string, headers: Record<string, string>): Promise<number> {
  return (await app.request(url.slice(API.length), { method: 'PUT', headers: { ...headers, 'content-length': String(GLB.byteLength) }, body: GLB })).status;
}

/** Réserve, envoie le modèle et lance : le parcours complet d'un rendu. */
async function shoot(token: string, label?: string) {
  const { created } = await reserve(token, label);
  if (!created) throw new Error('reservation refused');
  expect(await upload(created.upload.url, created.upload.headers)).toBeLessThan(300);
  const started = await call('POST', `/v1/renders/${created.render.id}/start`, token);
  return { id: created.render.id, status: started.status, body: (await started.json()) as unknown };
}

async function list(token: string, headers: Record<string, string> = {}) {
  const response = await call('GET', '/v1/renders', token, undefined, headers);
  return response.ok ? listRendersResponseSchema.parse(await response.json()) : null;
}

beforeEach(() => {
  backend = new MemoryBackend();
  backend.addUser('alice', ALICE);
  backend.addUser('bob', BOB);
  orgA = backend.seedOrganization(ALICE, 'Atelier A', 'atelier-a');
  backend.seedOrganization(BOB, 'Atelier B', 'atelier-b');
  bucket = new MemoryBucket();
  files = signedFileStore({ bucket, secret: 'test-signing-secret', publicUrl: API });
  build();
});

describe('photoreal renders (EF-34)', () => {
  it('reserves a render, takes the model by signed link, renders and serves the image', async () => {
    expect(await list('alice')).toMatchObject({ enabled: true, usage: { limit: 20, used: 0 }, renders: [] });
    const done = await shoot('alice');
    expect(done.status).toBe(200);
    expect(renderSchema.parse(done.body)).toMatchObject({ state: 'succeeded', label: 'Bibliothèque Trame', error: '' });
    const after = await list('alice');
    expect(after?.usage.used).toBe(1);
    expect(after?.renders[0]?.sizeBytes).toBeGreaterThan(0);
    const link = renderFileResponseSchema.parse(await (await call('GET', `/v1/renders/${done.id}/file`, 'alice')).json());
    const image = await app.request(link.url.slice(API.length));
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');
  });

  it('does not count a render that fails, and keeps its real cost (EF-34)', async () => {
    const failed = await shoot('alice', 'Table en panne');
    expect(renderSchema.parse(failed.body)).toMatchObject({ state: 'failed', error: 'renderer_failed' });
    expect((await list('alice'))?.usage.used).toBe(0);
    expect((await call('GET', `/v1/renders/${failed.id}/file`, 'alice')).status).toBe(404);
    expect(backend.renderRows[0]?.costUsd).toBeGreaterThan(0);
  });

  it('refuses an image whose model does not have the announced dimensions', async () => {
    const distorted = await shoot('alice', 'Buffet deforme');
    expect(renderSchema.parse(distorted.body)).toMatchObject({ state: 'failed', error: 'dimension_mismatch' });
    expect((await list('alice'))?.usage.used).toBe(0);
  });

  it('gives the unit back when the renderer cannot be reached', async () => {
    build({ launch: async () => false });
    const lost = await shoot('alice');
    expect(lost.status).toBe(503);
    expect((await list('alice'))?.usage.used).toBe(0);
    build({ launch: async () => Promise.reject(new Error('réseau')) });
    expect((await shoot('alice')).status).toBe(503);
    expect((await list('alice'))?.renders.every((render) => render.error === 'renderer_unavailable')).toBe(true);
  });

  it('hands the worker signed links and no identity, and accepts its result only with the secret', async () => {
    const seen: RenderJobPayload[] = [];
    build({
      launch: async (payload) => {
        seen.push(payload);
        return true;
      },
    });
    const pending = await shoot('alice');
    expect(renderSchema.parse(pending.body).state).toBe('queued');
    const [payload] = seen;
    if (!payload) throw new Error('no payload');
    expect(payload).toMatchObject({ kind: 'render', size: { width: 1600, height: 1200 }, dimensions: { width: 1.8, depth: 0.34, height: 2.1 }, toleranceM: 0.001 });
    const sent = JSON.stringify(payload);
    for (const secret of [ALICE.email, ALICE.id, 'Atelier A', 'Bibliothèque']) expect(sent).not.toContain(secret);

    const report = (secret: string, body: unknown) =>
      app.request(payload.callbackUrl.slice(API.length), { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const good = { ok: true, measured: { width: 1.8, depth: 0.34, height: 2.1 }, computeSeconds: 8 };
    expect((await report('mauvais-secret', good)).status).toBe(404);
    // Sans image réellement écrite, le rendu échoue, quoi qu'annonce le worker.
    expect(await (await report(payload.callbackSecret, good)).json()).toEqual({ outcome: 'ok' });
    expect((await list('alice'))?.renders[0]).toMatchObject({ state: 'failed', error: 'image_missing' });
    expect(await (await report(payload.callbackSecret, good)).json()).toEqual({ outcome: 'duplicate' });
  });

  it('writes the image through the signed link, then records the render', async () => {
    let payload: RenderJobPayload | undefined;
    build({
      launch: async (received) => {
        payload = received;
        return true;
      },
    });
    const pending = await shoot('alice');
    if (!payload) throw new Error('no payload');
    const model = await app.request(payload.input.url.slice(API.length));
    expect(new Uint8Array(await model.arrayBuffer())).toEqual(GLB);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const put = await app.request(payload.output.url.slice(API.length), { method: 'PUT', headers: { ...payload.output.headers, 'content-length': String(png.byteLength) }, body: png });
    expect(put.status).toBeLessThan(300);
    const done = await app.request(payload.callbackUrl.slice(API.length), {
      method: 'POST',
      headers: { authorization: `Bearer ${payload.callbackSecret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ok: true, measured: { width: 1.8003, depth: 0.34, height: 2.1 }, computeSeconds: 8.1 }),
    });
    expect(await done.json()).toEqual({ outcome: 'ok' });
    expect((await list('alice'))?.renders[0]).toMatchObject({ id: pending.id, state: 'succeeded', sizeBytes: png.byteLength });
    expect(backend.renderRows[0]?.costUsd).toBeCloseTo(0.00324, 5);
  });

  it('stops at the workshop limit and pauses for everyone at the monthly ceiling', async () => {
    backend.renderLimit = 1;
    expect((await shoot('alice')).status).toBe(200);
    const refused = await reserve('alice');
    expect(refused.status).toBe(403);
    expect(refused.code).toBe('render_quota_reached');
    backend.aiCeilingUsd = 0.001;
    const paused = await reserve('bob');
    expect(paused.status).toBe(503);
    expect(paused.code).toBe('renders_paused');
    expect((await list('bob'))?.usage.paused).toBe(true);
  });

  it('keeps two workshops apart', async () => {
    const mine = await shoot('alice');
    expect((await list('bob'))?.renders).toEqual([]);
    expect((await call('GET', `/v1/renders/${mine.id}/file`, 'bob')).status).toBe(404);
    expect((await call('POST', `/v1/renders/${mine.id}/start`, 'bob')).status).toBe(404);
    expect((await reserve('bob', undefined, { [ORG_HEADER]: orgA })).status).toBe(403);
    expect(await list('bob', { [ORG_HEADER]: orgA })).toBeNull();
  });

  it('refuses to start without the model, twice, or with an invalid request', async () => {
    const { created } = await reserve('alice');
    if (!created) throw new Error('reservation refused');
    expect((await call('POST', `/v1/renders/${created.render.id}/start`, 'alice')).status).toBe(409);
    expect(await upload(created.upload.url, created.upload.headers)).toBeLessThan(300);
    expect((await call('POST', `/v1/renders/${created.render.id}/start`, 'alice')).status).toBe(200);
    expect((await call('POST', `/v1/renders/${created.render.id}/start`, 'alice')).status).toBe(409);
    expect((await call('POST', '/v1/renders', 'alice', { ...request(), recipe: { ambiance: 'studio', angle: 'three_quarter', format: 'landscape', script: 'import os' } })).status).toBe(400);
    expect((await call('POST', '/v1/renders', 'alice', { ...request(), dimensions: { width: 0, depth: 1, height: 1 } })).status).toBe(400);
    const again = request();
    expect((await call('POST', '/v1/renders', 'alice', again)).status).toBe(201);
    expect((await call('POST', '/v1/renders', 'alice', again)).status).toBe(409);
  });

  it('says so when no renderer is configured', async () => {
    build(null);
    expect((await list('alice'))?.enabled).toBe(false);
    expect((await reserve('alice')).status).toBe(503);
  });
});
