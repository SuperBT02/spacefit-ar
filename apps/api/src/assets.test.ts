import {
  assetFileResponseSchema,
  assetSchema,
  createAssetResponseSchema,
  listAssetsResponseSchema,
  ORG_HEADER,
  organizationSchema,
  type Asset,
  type JobPayload,
} from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { MemoryBucket, signedFileStore, type FileStore } from './files';
import type { JobLauncher, JobRequest } from './jobs';
import { MemoryBackend } from './testing/memoryBackend';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const API = 'http://api.test';

let backend: MemoryBackend;
let bucket: MemoryBucket;
let files: FileStore;
let app: ReturnType<typeof createApp>;
let clock: number;

function build(launcher: JobLauncher | 'mock' | null): void {
  app = createApp(backend, { allowedOrigins: [], assets: { files, launcher } });
}

function call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

/** Envoie des octets sur un lien signé, comme le navigateur. */
function put(url: string, bytes: Uint8Array<ArrayBuffer>): Promise<Response> {
  return Promise.resolve(
    app.request(url.replace(API, ''), { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.byteLength) }, body: bytes }),
  );
}

const fileBytes = (size: number): Uint8Array<ArrayBuffer> => new Uint8Array(size).fill(7);

async function createOrg(token: string, slug: string): Promise<string> {
  const response = await call('POST', '/v1/organizations', token, { name: `Atelier ${slug}`, slug });
  return organizationSchema.parse(await response.json()).id;
}

/** Déclare un fichier, l'envoie, signale la fin de l'envoi. Rend le fichier tel que l'API le décrit ensuite. */
async function upload(token: string, name: string, size = 64): Promise<Asset> {
  const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', token, { name, sizeBytes: size })).json());
  expect((await put(created.upload.url, fileBytes(size))).status).toBe(204);
  const done = await call('POST', `/v1/assets/${created.asset.id}/uploaded`, token);
  expect(done.status).toBe(200);
  return assetSchema.parse(await done.json());
}

const confirmMm = { scale: { mode: 'unit', unit: 'mm' }, front: 'front', furnitureKind: 'buffet' };

async function usage(token: string): Promise<number> {
  return listAssetsResponseSchema.parse(await (await call('GET', '/v1/assets', token)).json()).usage.used;
}

/** Lanceur qui garde la demande sans y répondre : le test joue le convertisseur. */
function capturing(): { launcher: JobLauncher; last: () => JobRequest } {
  const requests: JobRequest[] = [];
  return {
    launcher: { launch: async (request) => (requests.push(request), true) },
    last: () => {
      const request = requests.at(-1);
      if (!request) throw new Error('no job launched');
      return request;
    },
  };
}

function report(payload: JobPayload, body: unknown, secret = payload.callbackSecret): Promise<Response> {
  return call('POST', payload.callbackUrl.replace(API, ''), secret, body);
}

const fidelity = (maxDeviationM: number): Record<string, unknown> => ({
  toleranceM: 0.0005,
  maxDeviationM,
  sourceDimensions: { width: 1.6, depth: 0.45, height: 0.8 },
  modelDimensions: { width: 1.6, depth: 0.45, height: 0.8 },
  parts: [{ id: 'part-0', name: 'Caisse', triangles: 12 }],
  partCount: 1,
  ignored: [],
  notes: [],
  durationSeconds: 1,
});

const analysisOk = {
  ok: true,
  sha256: 'a'.repeat(64),
  analysis: { declaredUnit: 'mm', rawSize: { width: 1600, depth: 450, height: 800 }, exact: true, parts: 1, triangles: 12, proposedFront: 'front', frontConfident: true },
  preview: null,
};

beforeEach(async () => {
  backend = new MemoryBackend();
  backend.addUser('alice-token', ALICE);
  backend.addUser('bob-token', BOB);
  bucket = new MemoryBucket();
  clock = Date.parse('2026-12-28T12:00:00Z');
  files = signedFileStore({ bucket, secret: 'test-signing-secret', publicUrl: API, now: () => clock });
  build('mock');
  await createOrg('alice-token', 'atelier-a');
});

describe('accepted files (EF-20)', () => {
  it('refuses a DWG with the advice to export it', async () => {
    const response = await call('POST', '/v1/assets', 'alice-token', { name: 'plan-cuisine.DWG', sizeBytes: 1000 });
    expect(response.status).toBe(415);
    const { error } = (await response.json()) as { error: { code: string; message: string } };
    expect(error.code).toBe('unsupported_format');
    expect(error.message).toMatch(/STEP.*DXF/);
    expect(backend.assets.size).toBe(0);
  });

  it('refuses an FBX for now, with the advice to export STEP or GLB', async () => {
    const response = await call('POST', '/v1/assets', 'alice-token', { name: 'canape.fbx', sizeBytes: 1000 });
    expect(response.status).toBe(415);
    expect(((await response.json()) as { error: { message: string } }).error.message).toMatch(/FBX.*STEP.*GLB/);
    expect(backend.assets.size).toBe(0);
  });

  it('refuses an unknown format and a file over 200 MB before anything is stored', async () => {
    expect((await call('POST', '/v1/assets', 'alice-token', { name: 'notes.pdf', sizeBytes: 1000 })).status).toBe(415);
    expect((await call('POST', '/v1/assets', 'alice-token', { name: 'gros.step', sizeBytes: 200 * 1024 * 1024 + 1 })).status).toBe(413);
    expect(backend.assets.size).toBe(0);
  });

  it('applies a lower limit where the storage of the environment imposes one, and names it', async () => {
    app = createApp(backend, { allowedOrigins: [], assets: { files, launcher: 'mock', maxAssetBytes: 50 * 1024 * 1024 } });
    const refused = await call('POST', '/v1/assets', 'alice-token', { name: 'gros.step', sizeBytes: 50 * 1024 * 1024 + 1 });
    expect(refused.status).toBe(413);
    expect(JSON.stringify(await refused.json())).toContain('50 Mo');
    expect((await call('POST', '/v1/assets', 'alice-token', { name: 'buffet.step', sizeBytes: 50 * 1024 * 1024 })).status).toBe(201);
  });

  it('keeps the import closed when no storage or no converter is configured', async () => {
    app = createApp(backend, { allowedOrigins: [] });
    expect((await call('GET', '/v1/assets', 'alice-token')).status).toBe(503);
    build(null);
    expect((await call('POST', '/v1/assets', 'alice-token', { name: 'buffet.step', sizeBytes: 10 })).status).toBe(503);
  });
});

describe('upload by signed link (EF-24)', () => {
  it('stores the original under the workshop folder and never lets it be rewritten', async () => {
    const orgId = [...backend.organizations.keys()][0];
    const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', 'alice-token', { name: 'buffet.step', sizeBytes: 64 })).json());
    expect(created.asset.status).toBe('uploading');
    expect((await put(created.upload.url, fileBytes(64))).status).toBe(204);
    expect([...bucket.objects.keys()]).toEqual([`org/${orgId}/assets/${created.asset.id}/original.step`]);
    expect((await put(created.upload.url, fileBytes(64))).status).toBe(409);
    expect(bucket.objects.get(`org/${orgId}/assets/${created.asset.id}/original.step`)).toEqual(fileBytes(64));
  });

  it('refuses a bigger body, a forged link, an expired link and a link used for another operation', async () => {
    const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', 'alice-token', { name: 'buffet.step', sizeBytes: 64 })).json());
    expect((await put(created.upload.url, fileBytes(65))).status).toBe(413);
    expect((await put(`${created.upload.url.slice(0, -2)}xx`, fileBytes(64))).status).toBe(404);
    expect((await call('GET', created.upload.url.replace(API, ''))).status).toBe(404);
    clock += 3601 * 1000;
    expect((await put(created.upload.url, fileBytes(64))).status).toBe(404);
    expect(bucket.objects.size).toBe(0);
  });

  it('does not start the analysis before the whole file has arrived', async () => {
    const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', 'alice-token', { name: 'buffet.step', sizeBytes: 64 })).json());
    const early = await call('POST', `/v1/assets/${created.asset.id}/uploaded`, 'alice-token');
    expect(early.status).toBe(409);
    expect(((await early.json()) as { error: { code: string } }).error.code).toBe('upload_missing');
    expect(backend.jobs.size).toBe(0);
  });
});

describe('scale confirmation and conversion (EF-21, EF-22)', () => {
  it('waits for the craftsman, then converts and serves the model by a short-lived link', async () => {
    const analysed = await upload('alice-token', 'buffet.step');
    expect(analysed.status).toBe('needs_confirmation');
    expect(analysed.analysis?.rawSize).toEqual({ width: 1600, depth: 450, height: 800 });
    expect(analysed.derivatives.map((derivative) => derivative.kind)).toEqual(['preview']);
    expect(await usage('alice-token')).toBe(0);

    const confirmed = await call('POST', `/v1/assets/${analysed.id}/confirm`, 'alice-token', confirmMm);
    expect(confirmed.status).toBe(200);
    const ready = assetSchema.parse(await confirmed.json());
    expect(ready.status).toBe('ready');
    expect(ready.dimensions).toEqual({ width: 1.6, depth: 0.45, height: 0.8 });
    expect(ready.editability).toBe('solid');
    expect(ready.report?.maxDeviationM).toBeLessThanOrEqual(0.0005);
    expect(ready.derivatives.map((derivative) => derivative.kind).sort()).toEqual(['mobile', 'preview', 'web']);
    expect(await usage('alice-token')).toBe(1);

    const link = assetFileResponseSchema.parse(await (await call('GET', `/v1/assets/${analysed.id}/files/web`, 'alice-token')).json());
    const model = await call('GET', link.url.replace(API, ''));
    expect(model.status).toBe(200);
    expect(model.headers.get('content-type')).toBe('model/gltf-binary');
    expect(new TextDecoder().decode((await model.arrayBuffer()).slice(0, 4))).toBe('glTF');
    clock += 601 * 1000;
    expect((await call('GET', link.url.replace(API, ''))).status).toBe(404);

    // Un fichier prêt ne se reconvertit pas : des versions partagées en dépendent.
    expect((await call('POST', `/v1/assets/${analysed.id}/confirm`, 'alice-token', confirmMm)).status).toBe(409);
  });

  it('deduces the unit from a known dimension, on the side chosen as the front', async () => {
    const analysed = await upload('alice-token', 'buffet.step');
    // La face avant est le côté droit : la « largeur » saisie (45 cm) se lit sur la profondeur du fichier.
    const response = await call('POST', `/v1/assets/${analysed.id}/confirm`, 'alice-token', {
      scale: { mode: 'known', axis: 'width', value: 0.45 },
      front: 'right',
    });
    const ready = assetSchema.parse(await response.json());
    expect(ready.unitScale).toBe(0.001);
    expect(ready.dimensions).toEqual({ width: 0.45, depth: 1.6, height: 0.8 });
  });

  it('refuses a unit that gives an impossible size, and a conversion before the analysis', async () => {
    const analysed = await upload('alice-token', 'buffet.step');
    const metres = await call('POST', `/v1/assets/${analysed.id}/confirm`, 'alice-token', { ...confirmMm, scale: { mode: 'unit', unit: 'm' } });
    expect(metres.status).toBe(400);

    const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', 'alice-token', { name: 'autre.step', sizeBytes: 64 })).json());
    expect((await call('POST', `/v1/assets/${created.asset.id}/confirm`, 'alice-token', confirmMm)).status).toBe(409);
    expect(await usage('alice-token')).toBe(0);
  });

  it('rejects a conversion beyond 0.5 mm and gives the quota back (EF-22, EF-34)', async () => {
    const analysed = await upload('alice-token', 'console-hors-tolerance.stl');
    const response = await call('POST', `/v1/assets/${analysed.id}/confirm`, 'alice-token', confirmMm);
    const rejected = assetSchema.parse(await response.json());
    expect(rejected.status).toBe('rejected');
    expect(rejected.rejection).toBe('out_of_tolerance');
    expect(rejected.report?.maxDeviationM).toBe(0.0014);
    expect(rejected.derivatives.map((derivative) => derivative.kind)).toEqual(['preview']);
    expect(await usage('alice-token')).toBe(0);
    expect((await call('GET', `/v1/assets/${analysed.id}/files/web`, 'alice-token')).status).toBe(404);
  });

  it('applies the tolerance itself, whatever the converter claims', async () => {
    const { launcher, last } = capturing();
    build(launcher);
    const analysing = await upload('alice-token', 'buffet.step');
    expect(analysing.status).toBe('analysing');
    expect((await report(last().payload, analysisOk)).status).toBe(200);
    await call('POST', `/v1/assets/${analysing.id}/confirm`, 'alice-token', confirmMm);
    const job = last();
    await files.put(job.keys.web ?? '', fileBytes(32));
    const optimistic = {
      ok: true,
      editability: 'solid',
      dimensions: { width: 1.6, depth: 0.45, height: 0.8 },
      report: fidelity(0.0001),
      outputs: [{ kind: 'web', sizeBytes: 32, triangles: 12, maxDeviationM: 0.0014, sha256: 'c'.repeat(64) }],
    };
    expect((await report(job.payload, optimistic)).status).toBe(200);
    const asset = assetSchema.parse(await (await call('GET', `/v1/assets/${analysing.id}`, 'alice-token')).json());
    expect(asset.status).toBe('rejected');
    expect(asset.report?.maxDeviationM).toBe(0.0014);
    expect(await usage('alice-token')).toBe(0);
  });

  it('rejects an empty file at the analysis, with nothing charged', async () => {
    const empty = await upload('alice-token', 'vide.obj');
    expect(empty.status).toBe('rejected');
    expect(empty.rejection).toBe('empty');
    expect(await usage('alice-token')).toBe(0);
  });
});

describe('jobs: secret, idempotency, deadline, quota', () => {
  it('records a result only with the secret of that very job, and only once', async () => {
    const { launcher, last } = capturing();
    build(launcher);
    const first = await upload('alice-token', 'buffet.step');
    const firstJob = last().payload;
    const second = await upload('alice-token', 'table.glb');
    const secondJob = last().payload;

    expect((await call('POST', firstJob.callbackUrl.replace(API, ''), undefined, analysisOk)).status).toBe(401);
    expect((await report(firstJob, analysisOk, 'f'.repeat(64))).status).toBe(404);
    expect((await report(firstJob, analysisOk, secondJob.callbackSecret)).status).toBe(404);
    expect((await call('POST', `/jobs/${'x'.repeat(40)}/report`, firstJob.callbackSecret, analysisOk)).status).toBe(404);
    expect((await call('GET', `/v1/assets/${first.id}`, 'alice-token').then((r) => r.json()) as Asset).status).toBe('analysing');

    const recorded = await report(firstJob, analysisOk);
    expect(await recorded.json()).toEqual({ outcome: 'recorded' });
    expect(await (await report(firstJob, { ok: false, reason: 'failed' })).json()).toEqual({ outcome: 'duplicate' });
    expect((await call('GET', `/v1/assets/${first.id}`, 'alice-token').then((r) => r.json()) as Asset).status).toBe('needs_confirmation');
    expect((await call('GET', `/v1/assets/${second.id}`, 'alice-token').then((r) => r.json()) as Asset).status).toBe('analysing');
  });

  it('closes the job as failed when the converter sends something unreadable', async () => {
    const { launcher, last } = capturing();
    build(launcher);
    const asset = await upload('alice-token', 'buffet.step');
    expect((await report(last().payload, { ok: true, analysis: { rawSize: 'grand' } })).status).toBe(400);
    expect((await call('GET', `/v1/assets/${asset.id}`, 'alice-token').then((r) => r.json()) as Asset).status).toBe('failed');
  });

  it('does not launch a second job when the same request is replayed', async () => {
    const { launcher } = capturing();
    build(launcher);
    const asset = await upload('alice-token', 'buffet.step');
    expect((await call('POST', `/v1/assets/${asset.id}/uploaded`, 'alice-token')).status).toBe(409);
    expect(backend.jobs.size).toBe(1);
  });

  it('fails the file and frees the quota when the converter never answers', async () => {
    const { launcher, last } = capturing();
    build(launcher);
    const asset = await upload('alice-token', 'buffet.step');
    await report(last().payload, analysisOk);
    await call('POST', `/v1/assets/${asset.id}/confirm`, 'alice-token', confirmMm);
    expect(await usage('alice-token')).toBe(1);
    const late = last().payload;

    backend.advance(21 * 60 * 1000);
    const timedOut = assetSchema.parse(await (await call('GET', `/v1/assets/${asset.id}`, 'alice-token')).json());
    expect([timedOut.status, timedOut.rejection]).toEqual(['failed', 'timeout']);
    expect(await usage('alice-token')).toBe(0);
    expect(await (await report(late, { ok: false, reason: 'failed' })).json()).toEqual({ outcome: 'duplicate' });

    // L'artisan relance : nouvelle clé d'idempotence, nouveau job.
    expect((await call('POST', `/v1/assets/${asset.id}/confirm`, 'alice-token', confirmMm)).status).toBe(200);
    expect(await usage('alice-token')).toBe(1);
  });

  it('answers 503 and charges nothing when the converter cannot be reached', async () => {
    build({ launch: async () => false });
    const created = createAssetResponseSchema.parse(await (await call('POST', '/v1/assets', 'alice-token', { name: 'buffet.step', sizeBytes: 64 })).json());
    await put(created.upload.url, fileBytes(64));
    expect((await call('POST', `/v1/assets/${created.asset.id}/uploaded`, 'alice-token')).status).toBe(503);
    expect((await call('GET', `/v1/assets/${created.asset.id}`, 'alice-token').then((r) => r.json()) as Asset).status).toBe('failed');

    // Le convertisseur revient : la même route relance l'analyse, sans renvoyer le fichier.
    build('mock');
    const retried = await call('POST', `/v1/assets/${created.asset.id}/uploaded`, 'alice-token');
    expect(assetSchema.parse(await retried.json()).status).toBe('needs_confirmation');
  });

  it('stops at the monthly conversion quota', async () => {
    backend.conversionQuota = 1;
    const first = await upload('alice-token', 'buffet.step');
    const second = await upload('alice-token', 'table.step');
    expect((await call('POST', `/v1/assets/${first.id}/confirm`, 'alice-token', confirmMm)).status).toBe(200);
    const refused = await call('POST', `/v1/assets/${second.id}/confirm`, 'alice-token', confirmMm);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('quota_reached');
  });
});

describe('isolation between workshops (EF-40)', () => {
  it('hides a file, its links and its jobs from another workshop', async () => {
    const orgB = await createOrg('bob-token', 'atelier-b');
    const asset = await upload('alice-token', 'buffet.step');
    await call('POST', `/v1/assets/${asset.id}/confirm`, 'alice-token', confirmMm);

    expect(listAssetsResponseSchema.parse(await (await call('GET', '/v1/assets', 'bob-token')).json()).assets).toEqual([]);
    for (const [method, path, body] of [
      ['GET', `/v1/assets/${asset.id}`, undefined],
      ['GET', `/v1/assets/${asset.id}/files/web`, undefined],
      ['GET', `/v1/assets/${asset.id}/files/original`, undefined],
      ['POST', `/v1/assets/${asset.id}/uploaded`, undefined],
      ['POST', `/v1/assets/${asset.id}/confirm`, confirmMm],
    ] as const) {
      expect((await call(method, path, 'bob-token', body)).status, `${method} ${path}`).toBe(404);
    }
    // Désigner l'atelier de A dans l'en-tête ne donne rien : Bob n'en est pas membre.
    const orgA = [...backend.organizations.keys()].find((id) => id !== orgB) ?? '';
    expect((await call('GET', `/v1/assets/${asset.id}`, 'bob-token', undefined, { [ORG_HEADER]: orgA })).status).toBe(403);
    expect((await call('GET', '/v1/assets')).status).toBe(401);
  });
});

describe('imported file inside a client project (EF-04, EF-23)', () => {
  const CLIENT = { id: 'cccccccc-0000-4000-8000-000000000003', email: 'sonia@example.test' };
  const STRANGER = { id: 'dddddddd-0000-4000-8000-000000000004', email: 'hedi@example.test' };

  function creation(asset: Asset, size = asset.dimensions): Record<string, unknown> {
    const web = asset.derivatives.find((derivative) => derivative.kind === 'web');
    const node = { id: 'n_buffet', name: 'Buffet', parentId: null, visible: true, locked: false, kind: 'asset', assetId: asset.id, sha256: web?.sha256, size, partMaterials: {}, transform: { position: [0, 0.4, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } };
    return { schemaVersion: 2, id: 'c_buffet0123456789', name: 'Buffet', rootIds: ['n_buffet'], nodes: { n_buffet: node }, materials: {}, meta: { source: 'studio', createdAt: 1, updatedAt: 1 } };
  }

  async function project(document: Record<string, unknown>): Promise<{ projectId: string; variantId: string }> {
    expect((await call('PUT', '/v1/creations/c_buffet0123456789', 'alice-token', { baseRevision: 0, document })).status).toBe(201);
    const created = (await (await call('POST', '/v1/projects', 'alice-token', { title: 'Salle à manger' })).json()) as { id: string };
    const detail = (await (await call('POST', `/v1/projects/${created.id}/variants`, 'alice-token', { label: 'Importé', creationId: 'c_buffet0123456789' })).json()) as { variants: Array<{ id: string }> };
    return { projectId: created.id, variantId: detail.variants[0]?.id ?? '' };
  }

  async function ready(): Promise<Asset> {
    const analysed = await upload('alice-token', 'buffet.step');
    return assetSchema.parse(await (await call('POST', `/v1/assets/${analysed.id}/confirm`, 'alice-token', confirmMm)).json());
  }

  it('lets the invited client read the converted model of a shared version, and nothing else', async () => {
    backend.addUser('client-token', CLIENT);
    backend.addUser('stranger-token', STRANGER);
    const asset = await ready();
    const other = await ready();
    const { projectId, variantId } = await project(creation(asset));
    const guestFile = (kind: string, token = 'client-token', assetId = asset.id) => call('GET', `/v1/guest/projects/${projectId}/assets/${assetId}/files/${kind}`, token);

    // Invité, mais aucune version partagée : le fichier n'est pas encore à lui.
    await call('POST', `/v1/projects/${projectId}/guests`, 'alice-token', { email: CLIENT.email });
    expect((await guestFile('web')).status).toBe(404);

    const shared = await call('POST', `/v1/projects/${projectId}/variants/${variantId}/versions`, 'alice-token', {});
    expect(shared.status).toBe(201);
    expect(((await shared.json()) as { dimensions: unknown }).dimensions).toEqual({ width: 1.6, depth: 0.45, height: 0.8 });

    const link = assetFileResponseSchema.parse(await (await guestFile('web')).json());
    expect((await call('GET', link.url.replace(API, ''))).status).toBe(200);
    expect((await guestFile('mobile')).status).toBe(200);
    // Jamais l'original ni l'aperçu d'analyse, jamais un autre fichier de l'atelier, jamais sans invitation.
    expect((await guestFile('original')).status).toBe(404);
    expect((await guestFile('preview')).status).toBe(404);
    expect((await guestFile('web', 'client-token', other.id)).status).toBe(404);
    expect((await guestFile('web', 'stranger-token')).status).toBe(404);
    expect((await call('GET', `/v1/assets/${asset.id}/files/web`, 'client-token')).status).toBe(403);
  });

  it('refuses to freeze a version whose imported file does not match the database', async () => {
    const asset = await ready();
    // Le document annonce 2 m de large pour un fichier mesuré à 1,6 m : les cotes ne se reprennent pas de l'appareil.
    const { projectId, variantId } = await project(creation(asset, { width: 2, depth: 0.45, height: 0.8 }));
    const refused = await call('POST', `/v1/projects/${projectId}/variants/${variantId}/versions`, 'alice-token', {});
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('invalid_document');
  });
});
