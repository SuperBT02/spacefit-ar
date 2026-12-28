import { createApp } from './app';
import type { AssetOptions } from './assetRoutes';
import { signedFileStore, type Bucket } from './files';
import { httpLauncher } from './jobs';
import { noMailer, resendMailer } from './mailer';
import { supabaseBackend } from './supabaseBackend';

interface Bindings {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  /** Origines du front autorisées, séparées par des virgules. */
  ALLOWED_ORIGINS?: string;
  /** Adresse publique du front : sert aux liens des e-mails d'invitation. */
  WEB_APP_URL?: string;
  /** Clé Resend (secret). Absente : aucun e-mail n'est envoyé. */
  RESEND_API_KEY?: string;
  /** Expéditeur sur un domaine vérifié chez Resend, par exemple `Atelier <projets@exemple.com>`. */
  MAIL_FROM?: string;
  /** Bucket privé des fichiers importés (R2 ; simulé en local par `wrangler dev`). */
  FILES?: Bucket;
  /** Secret de signature des liens de fichiers et de rappel des jobs. */
  FILES_SIGNING_SECRET?: string;
  /** Adresse publique de cette API, base des liens signés. */
  API_PUBLIC_URL?: string;
  /** `mock` : convertisseur simulé. `http` : convertisseur à `CAD_WORKER_URL`. Absent : import fermé. */
  JOBS_MODE?: string;
  CAD_WORKER_URL?: string;
  /** Jeton d'accès au convertisseur (secret). */
  CAD_WORKER_TOKEN?: string;
}

/** Stockage et convertisseur des fichiers importés, ou rien si l'environnement n'est pas réglé. */
function assetOptions(env: Bindings): AssetOptions | undefined {
  if (!env.FILES || !env.FILES_SIGNING_SECRET || !env.API_PUBLIC_URL) return undefined;
  const files = signedFileStore({ bucket: env.FILES, secret: env.FILES_SIGNING_SECRET, publicUrl: env.API_PUBLIC_URL });
  if (env.JOBS_MODE === 'mock') return { files, launcher: 'mock' };
  if (env.JOBS_MODE === 'http' && env.CAD_WORKER_URL) {
    return { files, launcher: httpLauncher({ url: env.CAD_WORKER_URL, ...(env.CAD_WORKER_TOKEN ? { token: env.CAD_WORKER_TOKEN } : {}) }) };
  }
  return { files, launcher: null };
}

/** Point d'entrée Cloudflare Workers. */
export default {
  fetch(request: Request, env: Bindings): Response | Promise<Response> {
    const assets = assetOptions(env);
    const app = createApp(supabaseBackend({ url: env.SUPABASE_URL, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }), {
      allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      mailer: env.RESEND_API_KEY && env.MAIL_FROM ? resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM }) : noMailer,
      ...(env.WEB_APP_URL ? { webUrl: env.WEB_APP_URL } : {}),
      ...(assets ? { assets } : {}),
    });
    return app.fetch(request);
  },
};
