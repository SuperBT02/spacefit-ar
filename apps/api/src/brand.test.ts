import { brandSchema, publicShowcaseSchema, workshopBrandingSchema } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { sniffImage } from './brandRoutes';
import { MemoryBucket, signedFileStore } from './files';
import { MemoryBackend } from './testing/memoryBackend';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const MEMBER = { id: 'cccccccc-0000-4000-8000-000000000003', email: 'membre@atelier-a.test' };
const API = 'https://api.example.test';

const PNG: Uint8Array<ArrayBuffer> = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SVG: Uint8Array<ArrayBuffer> = new Uint8Array(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));

let backend: MemoryBackend;
let bucket: MemoryBucket;
let app: ReturnType<typeof createApp>;

function call(method: string, path: string, token?: string, body?: Record<string, unknown> | Uint8Array<ArrayBuffer>): Promise<Response> {
  const binary = body instanceof Uint8Array;
  return Promise.resolve(
    app.request(path.replace(API, ''), {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : binary ? { 'content-type': 'application/octet-stream', 'content-length': String(body.byteLength) } : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: binary ? body : JSON.stringify(body) }),
    }),
  );
}

beforeEach(() => {
  backend = new MemoryBackend();
  for (const [token, user] of [['alice', ALICE], ['bob', BOB], ['membre', MEMBER]] as const) backend.addUser(token, user);
  const orgA = backend.seedOrganization(ALICE, 'Atelier A', 'atelier-a');
  backend.organizations.get(orgA)?.members.set(MEMBER.id, 'member');
  backend.seedOrganization(BOB, 'Atelier B', 'atelier-b');
  bucket = new MemoryBucket();
  app = createApp(backend, { allowedOrigins: [], assets: { files: signedFileStore({ bucket, secret: 'test-secret', publicUrl: API }), launcher: null } });
});

describe('workshop brand (EF-41)', () => {
  it('lets the owner set two colours, shown with the public showcase', async () => {
    const set = await call('PUT', '/v1/workshop/branding', 'alice', { primary: '#1F4A3D', accent: '#f2d57a' });
    expect(brandSchema.parse(await set.json())).toMatchObject({ primary: '#1f4a3d', accent: '#f2d57a', logoVersion: null });
    expect(workshopBrandingSchema.parse(await (await call('GET', '/v1/workshop/branding', 'membre')).json()).primary).toBe('#1f4a3d');
    expect(publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-a')).json()).brand.accent).toBe('#f2d57a');
    expect(publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-b')).json()).brand).toEqual({ primary: null, accent: null, logoVersion: null });
  });

  it('accepts nothing but #rrggbb: no free CSS', async () => {
    for (const primary of ['red', '#fff', 'url(https://x.example/a.png)', '#1f4a3d; background: red']) {
      expect((await call('PUT', '/v1/workshop/branding', 'alice', { primary, accent: '#f2d57a' })).status).toBe(400);
    }
    expect((await call('PUT', '/v1/workshop/branding', 'alice', { primary: null, accent: null })).status).toBe(200);
  });

  it('reserves the brand to the owner of that workshop', async () => {
    expect((await call('PUT', '/v1/workshop/branding', 'membre', { primary: '#000000', accent: '#ffffff' })).status).toBe(403);
    expect((await call('PUT', '/v1/workshop/logo', 'membre', PNG)).status).toBe(403);
    expect(bucket.objects.size).toBe(0);
    // Bob règle SA marque : celle d'Alice ne bouge pas.
    await call('PUT', '/v1/workshop/branding', 'bob', { primary: '#000000', accent: '#ffffff' });
    expect(publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-a')).json()).brand.primary).toBeNull();
  });

  it('stores a logo recognised by its bytes, under a key computed by the database, and serves it to visitors', async () => {
    expect((await call('GET', '/public/showcases/atelier-a/logo')).status).toBe(404);
    const sent = await call('PUT', '/v1/workshop/logo', 'alice', PNG);
    expect(brandSchema.parse(await sent.json()).logoVersion).not.toBeNull();
    const orgId = [...backend.organizations.values()].find((org) => org.slug === 'atelier-a')?.id;
    expect([...bucket.objects.keys()]).toEqual([`org/${orgId}/brand/logo.png`]);

    const redirect = await call('GET', '/public/showcases/atelier-a/logo');
    expect(redirect.status).toBe(302);
    const served = await call('GET', redirect.headers.get('location') ?? '');
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);

    expect((await call('DELETE', '/v1/workshop/logo', 'alice')).status).toBe(200);
    expect((await call('GET', '/public/showcases/atelier-a/logo')).status).toBe(404);
  });

  it('refuses an SVG, an unknown file and an oversized image', async () => {
    const svg = await call('PUT', '/v1/workshop/logo', 'alice', SVG);
    expect(svg.status).toBe(415);
    expect(await svg.json()).toMatchObject({ error: { code: 'unsupported_image' } });
    expect((await call('PUT', '/v1/workshop/logo', 'alice', new Uint8Array(600 * 1024).fill(0xff))).status).toBe(413);
    expect(bucket.objects.size).toBe(0);
  });

  it('recognises PNG, JPEG and WebP only', () => {
    expect(sniffImage(PNG)).toBe('png');
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('webp');
    expect(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull();
    expect(sniffImage(SVG)).toBeNull();
  });
});
