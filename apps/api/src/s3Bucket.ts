import type { Bucket } from './files';

/**
 * Bucket tenu par le protocole S3 (signature AWS V4), pour un environnement sans liaison R2 :
 * le stockage de Supabase sur la version de test, ou tout autre service compatible. Même
 * interface `Bucket` que R2 : le reste de l'API ne voit pas la différence.
 *
 * Les clés d'accès S3 ne valent que pour le stockage, jamais pour la base : ce ne sont pas des
 * clés de service. Elles restent des secrets du Worker, hors du dépôt et du navigateur.
 */
export interface S3BucketConfig {
  /** Point d'entrée S3, par exemple `https://<ref>.storage.supabase.co/storage/v1/s3`. */
  endpoint: string;
  region: string;
  /** Nom du bucket privé. */
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  fetch?: typeof fetch;
  now?: () => number;
}

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, text: string): Promise<ArrayBuffer> {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', imported, encoder.encode(text));
}

/** Encodage d'un segment de chemin selon la signature V4 (RFC 3986, plus strict que `encodeURIComponent`). */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Flux de taille annoncée, propre à Cloudflare Workers : sans lui, un envoi en flux n'a pas de `content-length`. */
type FixedLengthStreamConstructor = new (length: number) => TransformStream<Uint8Array, Uint8Array>;

export function s3Bucket(config: S3BucketConfig): Bucket {
  const send = config.fetch ?? fetch;
  const now = config.now ?? Date.now;
  const endpoint = new URL(config.endpoint.replace(/\/+$/, ''));
  const scopeSuffix = `${config.region}/s3/aws4_request`;

  async function request(method: 'HEAD' | 'GET' | 'PUT', key: string, body?: BodyInit, size?: number): Promise<Response> {
    const path = `${endpoint.pathname.replace(/\/+$/, '')}/${[config.bucket, ...key.split('/')].map(encodeSegment).join('/')}`;
    const stamp = new Date(now()).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = stamp.slice(0, 8);
    const headers: Record<string, string> = { host: endpoint.host, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': stamp };
    const signedHeaders = Object.keys(headers).sort().join(';');
    const canonical = [
      method,
      path,
      '',
      ...Object.keys(headers)
        .sort()
        .map((name) => `${name}:${headers[name] ?? ''}`),
      '',
      signedHeaders,
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', stamp, `${day}/${scopeSuffix}`, hex(await crypto.subtle.digest('SHA-256', encoder.encode(canonical)))].join('\n');
    let signingKey = await hmac(encoder.encode(`AWS4${config.secretAccessKey}`), day);
    for (const part of [config.region, 's3', 'aws4_request']) signingKey = await hmac(signingKey, part);
    const signature = hex(await hmac(signingKey, toSign));

    // `host` est signé mais posé par `fetch` lui-même.
    return send(`${endpoint.origin}${path}`, {
      method,
      headers: {
        'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
        'x-amz-date': stamp,
        authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${day}/${scopeSuffix}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
        ...(method === 'PUT' ? { 'content-type': 'application/octet-stream' } : {}),
        ...(size === undefined ? {} : { 'content-length': String(size) }),
      },
      ...(body === undefined ? {} : { body }),
    });
  }

  async function sizeOf(response: Response, key: string): Promise<number> {
    const size = Number(response.headers.get('content-length') ?? Number.NaN);
    if (!Number.isInteger(size) || size < 0) throw new Error(`storage: no size for ${key}`);
    return size;
  }

  async function write(key: string, body: BodyInit, size?: number): Promise<void> {
    const response = await request('PUT', key, body, size);
    if (!response.ok) throw new Error(`storage: PUT ${key} answered ${response.status}`);
    await response.body?.cancel();
  }

  return {
    async head(key) {
      const response = await request('HEAD', key);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`storage: HEAD ${key} answered ${response.status}`);
      return { size: await sizeOf(response, key) };
    },

    async get(key) {
      const response = await request('GET', key);
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok || !response.body) throw new Error(`storage: GET ${key} answered ${response.status}`);
      return { size: await sizeOf(response, key), body: response.body };
    },

    put,

    /** Envoi en flux, sans charger le fichier en mémoire : possible seulement là où la taille s'annonce. */
    async putSized(key, body, size) {
      const FixedLength = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
      if (!FixedLength) return put(key, body);
      await write(key, body.pipeThrough(new FixedLength(size)));
    },
  };

  async function put(key: string, body: ReadableStream<Uint8Array> | Uint8Array): Promise<void> {
    const bytes = new Uint8Array(body instanceof Uint8Array ? body : await new Response(body).arrayBuffer());
    await write(key, bytes, bytes.byteLength);
  }
}
