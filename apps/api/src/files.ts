import type { UploadTarget } from '@spacefit/contracts';

/**
 * Stockage des fichiers (originaux et modèles convertis). Troisième barrière d'isolation : le
 * bucket est privé, les clés sont sous `org/{orgId}/`, et rien n'en sort sans un lien signé de
 * courte durée, valable pour UNE clé et UNE opération.
 *
 * Ce module signe ses propres liens et sert les fichiers par l'API, au-dessus d'un bucket (R2,
 * simulé en local par `wrangler dev`). En ligne, les mêmes méthodes seront tenues par des liens
 * signés R2 directs : le reste de l'API ne voit que l'interface `FileStore`.
 */

/** Sous-ensemble de l'API d'un bucket R2 dont le stockage a besoin. */
export interface Bucket {
  head(key: string): Promise<{ size: number } | null>;
  get(key: string): Promise<{ size: number; body: ReadableStream<Uint8Array> } | null>;
  put(key: string, body: ReadableStream<Uint8Array> | Uint8Array): Promise<unknown>;
  /** Écriture en flux d'une taille connue, pour un stockage qui l'exige (protocole S3). Absente : `put`. */
  putSized?(key: string, body: ReadableStream<Uint8Array>, size: number): Promise<unknown>;
}

export interface FileStore {
  /** Adresse publique de l'API, sans barre finale : base des liens signés. */
  readonly publicUrl: string;
  /** Lien d'écriture. `immutable` : refusé si la clé existe déjà (l'original ne se réécrit pas, EF-24). */
  uploadTarget(key: string, options: { maxBytes: number; ttlSeconds: number; immutable: boolean }): Promise<UploadTarget>;
  downloadUrl(key: string, ttlSeconds: number): Promise<{ url: string; expiresAt: string }>;
  head(key: string): Promise<{ size: number } | null>;
  /** Écriture directe, sans lien : réservée au convertisseur simulé. */
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** Jeton signé pour une autre charge utile (rappel d'un job). */
  sign(payload: Record<string, string | number>, ttlSeconds: number): Promise<{ token: string; expiresAt: string }>;
  verify(token: string): Promise<Record<string, unknown> | null>;
  /** Sert `GET` ou `PUT /files/:token`. */
  serve(request: Request, token: string): Promise<Response>;
}

export interface SignedStoreConfig {
  bucket: Bucket;
  /** Secret de signature (HMAC-SHA-256). Jamais dans le dépôt ni dans le navigateur. */
  secret: string;
  /** Adresse publique de l'API, sans barre finale. */
  publicUrl: string;
  now?: () => number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

const CONTENT_TYPES: Record<string, string> = {
  glb: 'model/gltf-binary',
  usdz: 'model/vnd.usdz+zip',
  // Logos d'atelier (EF-41).
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

function plain(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export function signedFileStore(config: SignedStoreConfig): FileStore {
  const now = config.now ?? Date.now;
  const base = config.publicUrl.replace(/\/+$/, '');
  const key = crypto.subtle.importKey('raw', encoder.encode(config.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

  async function sign(payload: Record<string, string | number>, ttlSeconds: number): Promise<{ token: string; expiresAt: string }> {
    const expires = Math.floor(now() / 1000) + ttlSeconds;
    const body = toBase64Url(encoder.encode(JSON.stringify({ ...payload, e: expires })));
    const signature = await crypto.subtle.sign('HMAC', await key, encoder.encode(body));
    return { token: `${body}.${toBase64Url(new Uint8Array(signature))}`, expiresAt: new Date(expires * 1000).toISOString() };
  }

  async function verify(token: string): Promise<Record<string, unknown> | null> {
    const [body, signature, ...rest] = token.split('.');
    const signed = signature === undefined ? null : fromBase64Url(signature);
    if (body === undefined || signed === null || rest.length > 0) return null;
    if (!(await crypto.subtle.verify('HMAC', await key, signed, encoder.encode(body)))) return null;
    const bytes = fromBase64Url(body);
    if (bytes === null) return null;
    let payload: unknown;
    try {
      payload = JSON.parse(decoder.decode(bytes));
    } catch {
      return null;
    }
    if (typeof payload !== 'object' || payload === null) return null;
    const record = payload as Record<string, unknown>;
    return typeof record.e === 'number' && record.e * 1000 > now() ? record : null;
  }

  return {
    publicUrl: base,
    sign,
    verify,
    head: (target) => config.bucket.head(target),
    put: async (target, bytes) => {
      await config.bucket.put(target, bytes);
    },

    async uploadTarget(target, { maxBytes, ttlSeconds, immutable }) {
      const { token, expiresAt } = await sign({ k: target, m: 'PUT', s: maxBytes, i: immutable ? 1 : 0 }, ttlSeconds);
      return { url: `${base}/files/${token}`, method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, expiresAt };
    },

    async downloadUrl(target, ttlSeconds) {
      const { token, expiresAt } = await sign({ k: target, m: 'GET' }, ttlSeconds);
      return { url: `${base}/files/${token}`, expiresAt };
    },

    async serve(request, token) {
      const grant = await verify(token);
      // Même réponse pour un lien faux, expiré ou d'une autre opération : rien ne fuit.
      if (!grant || typeof grant.k !== 'string' || grant.m !== request.method) return plain(404, 'Lien invalide ou expiré.');
      const target = grant.k;

      if (request.method === 'GET') {
        const object = await config.bucket.get(target);
        if (!object) return plain(404, 'Fichier introuvable.');
        const extension = /\.([a-z0-9]+)$/.exec(target)?.[1] ?? '';
        return new Response(object.body, {
          headers: {
            'content-type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
            'content-length': String(object.size),
            'cache-control': 'private, max-age=300',
            'x-content-type-options': 'nosniff',
          },
        });
      }

      const length = Number(request.headers.get('content-length') ?? Number.NaN);
      const maxBytes = typeof grant.s === 'number' ? grant.s : 0;
      if (!Number.isInteger(length) || length <= 0) return plain(411, 'Taille du fichier manquante.');
      if (length > maxBytes) return plain(413, 'Fichier trop volumineux.');
      if (grant.i === 1 && (await config.bucket.head(target))) return plain(409, 'Ce fichier a déjà été envoyé.');
      if (!request.body) return plain(400, 'Fichier vide.');
      if (config.bucket.putSized) await config.bucket.putSized(target, request.body, length);
      else await config.bucket.put(target, request.body);
      const stored = await config.bucket.head(target);
      if (!stored || stored.size > maxBytes) return plain(413, 'Fichier trop volumineux.');
      return new Response(null, { status: 204 });
    },
  };
}

/** Bucket en mémoire, pour les tests. */
export class MemoryBucket implements Bucket {
  readonly objects = new Map<string, Uint8Array>();

  async head(key: string): Promise<{ size: number } | null> {
    const bytes = this.objects.get(key);
    return bytes ? { size: bytes.byteLength } : null;
  }

  async get(key: string): Promise<{ size: number; body: ReadableStream<Uint8Array> } | null> {
    const bytes = this.objects.get(key);
    if (!bytes) return null;
    return { size: bytes.byteLength, body: new Response(bytes.slice()).body ?? new ReadableStream<Uint8Array>() };
  }

  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array): Promise<void> {
    this.objects.set(key, body instanceof Uint8Array ? body.slice() : new Uint8Array(await new Response(body).arrayBuffer()));
  }
}

/** Clés de stockage d'un fichier importé. Les mêmes que celles que calcule la base. */
export function originalKey(orgId: string, assetId: string, format: string): string {
  return `org/${orgId}/assets/${assetId}/original.${format}`;
}

export function derivativeKey(orgId: string, assetId: string, kind: 'preview' | 'web' | 'mobile' | 'usdz'): string {
  return `org/${orgId}/assets/${assetId}/${kind}.${kind === 'usdz' ? 'usdz' : 'glb'}`;
}

/** Clés de stockage d'un rendu : le modèle envoyé et l'image rendue. Les mêmes que celles que calcule la base. */
export function renderKey(orgId: string, renderId: string, file: 'model' | 'image'): string {
  return `org/${orgId}/renders/${renderId}/${file === 'model' ? 'model.glb' : 'image.png'}`;
}
