import { MAX_LOGO_BYTES, orgSlugSchema, setBrandingRequestSchema, type LogoFormat } from '@spacefit/contracts';
import type { Hono } from 'hono';
import type { FileStore } from './files';
import { fail, readJson, type Env } from './http';
import type { Backend } from './ports';

/** Format d'une image d'après ses premiers octets. Le nom et le type annoncés ne comptent pas. */
export function sniffImage(bytes: Uint8Array): LogoFormat | null {
  const starts = (...signature: number[]): boolean => signature.every((value, index) => bytes[index] === value);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (starts(0xff, 0xd8, 0xff)) return 'jpeg';
  // RIFF....WEBP
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  return null;
}

/** Durée du lien signé vers un logo, et de sa mise en cache par le navigateur. */
const LOGO_TTL = 3600;

/**
 * Marque de l'atelier (EF-41) : deux couleurs et un logo. Les couleurs sont validées ici puis
 * par la base ; le logo est une image matricielle (PNG, JPEG ou WebP : pas de SVG, qui peut
 * porter du script), reconnue à ses octets, rangée sous une clé calculée par la base.
 */
export function registerBrandRoutes(app: Hono<Env>, backend: Backend, files: FileStore | undefined): void {
  app.get('/v1/workshop/branding', async (c) => {
    const branding = await c.get('data').branding.get(c.get('org').id);
    return branding ? c.json(branding) : fail(c, 404, 'not_found', 'Introuvable.');
  });

  app.put('/v1/workshop/branding', async (c) => {
    const body = setBrandingRequestSchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_request', 'Une couleur s’écrit #rrggbb.');
    const brand = await c.get('data').branding.set(c.get('org').id, body.data.primary, body.data.accent);
    if (brand === 'invalid') return fail(c, 400, 'invalid_request', 'Une couleur s’écrit #rrggbb.');
    return brand ? c.json(brand) : fail(c, 403, 'forbidden', 'Réservé au propriétaire de l’atelier.');
  });

  app.put('/v1/workshop/logo', async (c) => {
    if (!files) return fail(c, 503, 'converter_unavailable', 'Le stockage des fichiers n’est pas disponible pour le moment.');
    // Refus avant lecture : une image trop lourde n'est jamais chargée en mémoire.
    if (Number(c.req.header('content-length') ?? 0) > MAX_LOGO_BYTES) return fail(c, 413, 'file_too_large', 'Logo trop lourd : 512 ko au plus.');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_LOGO_BYTES) return fail(c, 413, 'file_too_large', 'Logo trop lourd : 512 ko au plus.');
    const format = sniffImage(bytes);
    if (!format) return fail(c, 415, 'unsupported_image', 'Format d’image non pris en charge : envoyez un PNG, un JPEG ou un WebP.');
    const declared = await c.get('data').branding.setLogo(c.get('org').id, format);
    if (!declared?.key) return fail(c, 403, 'forbidden', 'Réservé au propriétaire de l’atelier.');
    await files.put(declared.key, bytes);
    return c.json(declared.brand);
  });

  app.delete('/v1/workshop/logo', async (c) => {
    const cleared = await c.get('data').branding.setLogo(c.get('org').id, null);
    return cleared ? c.json(cleared.brand) : fail(c, 403, 'forbidden', 'Réservé au propriétaire de l’atelier.');
  });

  // Logo d'une vitrine, pour tous : redirection vers un lien signé de courte durée.
  app.get('/public/showcases/:slug/logo', async (c) => {
    const slug = orgSlugSchema.safeParse(c.req.param('slug'));
    const logo = files && slug.success ? await backend.public.logo(slug.data) : null;
    if (!files || !logo) return fail(c, 404, 'not_found', 'Introuvable.');
    const link = await files.downloadUrl(logo.key, LOGO_TTL);
    return c.redirect(link.url, 302);
  });
}
