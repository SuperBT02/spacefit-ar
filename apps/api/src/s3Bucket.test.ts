import { describe, expect, it } from 'vitest';
import { signedFileStore } from './files';
import { s3Bucket } from './s3Bucket';

const ACCESS = 'test-access-key';
const SECRET = 'test-secret-key';
const REGION = 'eu-west-3';
const NOW = Date.parse('2026-12-28T12:00:00Z');

interface Seen {
  method: string;
  url: string;
  headers: Headers;
}

/** Faux service S3 en mémoire : il refait la signature V4 de son côté et refuse tout écart. */
function fakeS3(): { fetch: typeof fetch; objects: Map<string, Uint8Array>; seen: Seen[] } {
  const objects = new Map<string, Uint8Array>();
  const seen: Seen[] = [];

  const encoder = new TextEncoder();
  const toHex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  async function mac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, text: string): Promise<ArrayBuffer> {
    const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return crypto.subtle.sign('HMAC', imported, encoder.encode(text));
  }

  async function expectedSignature(method: string, url: URL, stamp: string): Promise<string> {
    const day = stamp.slice(0, 8);
    const canonical = [method, url.pathname, '', `host:${url.host}`, 'x-amz-content-sha256:UNSIGNED-PAYLOAD', `x-amz-date:${stamp}`, '', 'host;x-amz-content-sha256;x-amz-date', 'UNSIGNED-PAYLOAD'].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', stamp, `${day}/${REGION}/s3/aws4_request`, toHex(await crypto.subtle.digest('SHA-256', encoder.encode(canonical)))].join('\n');
    let key = await mac(encoder.encode(`AWS4${SECRET}`), day);
    for (const part of [REGION, 's3', 'aws4_request']) key = await mac(key, part);
    return toHex(await mac(key, toSign));
  }

  const handler = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    seen.push({ method: request.method, url: request.url, headers: request.headers });
    const stamp = request.headers.get('x-amz-date') ?? '';
    const authorization = request.headers.get('authorization') ?? '';
    if (!authorization.includes(`Credential=${ACCESS}/${stamp.slice(0, 8)}/${REGION}/s3/aws4_request`)) return new Response(null, { status: 403 });
    if (!authorization.endsWith(`Signature=${await expectedSignature(request.method, url, stamp)}`)) return new Response(null, { status: 403 });

    const key = decodeURIComponent(url.pathname.replace('/storage/v1/s3/spacefit-files/', ''));
    if (request.method === 'PUT') {
      objects.set(key, new Uint8Array(await request.arrayBuffer()));
      return new Response(null, { status: 200 });
    }
    const bytes = objects.get(key);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(request.method === 'HEAD' ? null : bytes.slice(), { headers: { 'content-length': String(bytes.byteLength) } });
  };
  return { fetch: handler, objects, seen };
}

function build(secretAccessKey = SECRET): { bucket: ReturnType<typeof s3Bucket>; s3: ReturnType<typeof fakeS3> } {
  const s3 = fakeS3();
  const bucket = s3Bucket({
    endpoint: 'https://ref.storage.supabase.co/storage/v1/s3/',
    region: REGION,
    bucket: 'spacefit-files',
    accessKeyId: ACCESS,
    secretAccessKey,
    fetch: s3.fetch,
    now: () => NOW,
  });
  return { bucket, s3 };
}

const KEY = 'org/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed/assets/9c858901-8a57-4791-81fe-4c455b099bc9/original.step';

describe('S3 bucket (test storage without an R2 binding)', () => {
  it('writes, measures and reads an object with requests the service accepts as signed', async () => {
    const { bucket, s3 } = build();
    expect(await bucket.head(KEY)).toBeNull();
    expect(await bucket.get(KEY)).toBeNull();

    await bucket.put(KEY, new Uint8Array([1, 2, 3, 4]));
    expect(s3.objects.get(KEY)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(await bucket.head(KEY)).toEqual({ size: 4 });

    const object = await bucket.get(KEY);
    expect(object?.size).toBe(4);
    expect(new Uint8Array(await new Response(object?.body).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(s3.seen.every((request) => request.url.startsWith('https://ref.storage.supabase.co/storage/v1/s3/spacefit-files/org/'))).toBe(true);
  });

  it('writes a stream of a known size', async () => {
    const { bucket, s3 } = build();
    await bucket.putSized?.(KEY, new Response(new Uint8Array([9, 8, 7])).body ?? new ReadableStream<Uint8Array>(), 3);
    expect(s3.objects.get(KEY)).toEqual(new Uint8Array([9, 8, 7]));
  });

  it('signs the path as it is sent, special characters included', async () => {
    const { bucket, s3 } = build();
    await bucket.put("org/a/pièce (1)'.glb", new Uint8Array([1]));
    expect(s3.seen[0]?.url).toContain('/org/a/pi%C3%A8ce%20%281%29%27.glb');
    expect(s3.objects.has("org/a/pièce (1)'.glb")).toBe(true);
  });

  it('fails loudly instead of reporting a missing file when the storage refuses the request', async () => {
    const { bucket } = build('wrong-secret');
    await expect(bucket.head(KEY)).rejects.toThrow(/403/);
    await expect(bucket.put(KEY, new Uint8Array([1]))).rejects.toThrow(/403/);
  });

  it('serves the signed links of the API exactly like an R2 bucket', async () => {
    const { bucket, s3 } = build();
    const files = signedFileStore({ bucket, secret: 'link-secret', publicUrl: 'https://api.test', now: () => NOW });
    const upload = await files.uploadTarget(KEY, { maxBytes: 4, ttlSeconds: 60, immutable: true });
    const token = upload.url.split('/files/')[1] ?? '';
    const send = (): Promise<Response> =>
      files.serve(new Request(upload.url, { method: 'PUT', headers: { 'content-length': '4' }, body: new Uint8Array([1, 2, 3, 4]) }), token);
    expect((await send()).status).toBe(204);
    expect((await send()).status).toBe(409);
    expect(s3.objects.get(KEY)).toEqual(new Uint8Array([1, 2, 3, 4]));

    const download = await files.downloadUrl(KEY, 60);
    const served = await files.serve(new Request(download.url), download.url.split('/files/')[1] ?? '');
    expect(served.headers.get('content-length')).toBe('4');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });
});
