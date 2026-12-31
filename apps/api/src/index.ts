import { createApp } from './app';
import { claudeAssistant, mockAssistant, type Assistant } from './assistant/assistant';
import type { AssetOptions } from './assetRoutes';
import { signedFileStore, type Bucket } from './files';
import { httpLauncher } from './jobs';
import { noMailer, resendMailer } from './mailer';
import { httpRenderLauncher, type RenderLauncher } from './renderRoutes';
import { s3Bucket } from './s3Bucket';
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
  /** Sans liaison R2 : stockage par le protocole S3 (Supabase sur la version de test). Les deux clés sont des secrets. */
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  /** Plafond par fichier en Mo, si le stockage de cet environnement en impose un plus bas que 200. */
  MAX_ASSET_MB?: string;
  /** Secret de signature des liens de fichiers et de rappel des jobs. */
  FILES_SIGNING_SECRET?: string;
  /** Adresse publique de cette API, base des liens signés. */
  API_PUBLIC_URL?: string;
  /** `mock` : convertisseur simulé. `http` : convertisseur à `CAD_WORKER_URL`. Absent : import fermé. */
  JOBS_MODE?: string;
  CAD_WORKER_URL?: string;
  /** Jeton d'accès au convertisseur (secret). */
  CAD_WORKER_TOKEN?: string;
  /** `mock` : rendu simulé. `http` : worker Blender à `RENDER_WORKER_URL`. Absent : rendus fermés. */
  RENDER_MODE?: string;
  RENDER_WORKER_URL?: string;
  /** Jeton d'accès au worker de rendu (secret). */
  RENDER_WORKER_TOKEN?: string;
  /** Clé de l'API Claude (secret). Jamais dans le dépôt ni côté navigateur. */
  ANTHROPIC_API_KEY?: string;
  /** `mock` : réponses enregistrées, sans appel. `claude` : appels réels, si la clé est là. Absent : assistant fermé. */
  ASSISTANT_MODE?: string;
  /** Modèle de l'assistant, parmi ceux dont le tarif est connu. Par défaut : celui retenu par l'essai. */
  ASSISTANT_MODEL?: string;
  /** Domaine de la plateforme, pour les sous-domaines d'ateliers : `spacefit.app`. Absent tant qu'il n'est pas acheté. */
  BASE_DOMAIN?: string;
  /** Cible du CNAME des domaines propres : `domaines.spacefit.app`. */
  DOMAIN_CNAME_TARGET?: string;
}

/** Stockage et convertisseur des fichiers importés, ou rien si l'environnement n'est pas réglé. */
function fileBucket(env: Bindings): Bucket | undefined {
  if (env.FILES) return env.FILES;
  if (!env.S3_ENDPOINT || !env.S3_REGION || !env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) return undefined;
  return s3Bucket({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
}

function assetOptions(env: Bindings): AssetOptions | undefined {
  const bucket = fileBucket(env);
  if (!bucket || !env.FILES_SIGNING_SECRET || !env.API_PUBLIC_URL) return undefined;
  const megabytes = Number(env.MAX_ASSET_MB);
  const common = {
    files: signedFileStore({ bucket, secret: env.FILES_SIGNING_SECRET, publicUrl: env.API_PUBLIC_URL }),
    ...(Number.isFinite(megabytes) && megabytes > 0 ? { maxAssetBytes: Math.floor(megabytes * 1024 * 1024) } : {}),
  };
  if (env.JOBS_MODE === 'mock') return { ...common, launcher: 'mock' };
  if (env.JOBS_MODE === 'http' && env.CAD_WORKER_URL) {
    return { ...common, launcher: httpLauncher({ url: env.CAD_WORKER_URL, ...(env.CAD_WORKER_TOKEN ? { token: env.CAD_WORKER_TOKEN } : {}) }) };
  }
  return { ...common, launcher: null };
}

/** Moteur de rendu, ou rien si l'environnement n'est pas réglé. */
function rendererOf(env: Bindings): RenderLauncher | 'mock' | undefined {
  if (env.RENDER_MODE === 'mock') return 'mock';
  if (env.RENDER_MODE === 'http' && env.RENDER_WORKER_URL) {
    return httpRenderLauncher({ url: env.RENDER_WORKER_URL, ...(env.RENDER_WORKER_TOKEN ? { token: env.RENDER_WORKER_TOKEN } : {}) });
  }
  return undefined;
}

/** Assistant de cotes, ou rien si l'environnement n'est pas réglé. Une clé seule ne suffit pas : le mode se choisit. */
function assistantOf(env: Bindings): Assistant | undefined {
  if (env.ASSISTANT_MODE === 'mock') return mockAssistant;
  if (env.ASSISTANT_MODE === 'claude' && env.ANTHROPIC_API_KEY) return claudeAssistant({ apiKey: env.ANTHROPIC_API_KEY, model: env.ASSISTANT_MODEL });
  return undefined;
}

/** Point d'entrée Cloudflare Workers. */
export default {
  fetch(request: Request, env: Bindings): Response | Promise<Response> {
    const assets = assetOptions(env);
    const assistant = assistantOf(env);
    const renderer = rendererOf(env);
    const app = createApp(supabaseBackend({ url: env.SUPABASE_URL, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }), {
      allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      mailer: env.RESEND_API_KEY && env.MAIL_FROM ? resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM }) : noMailer,
      ...(env.WEB_APP_URL ? { webUrl: env.WEB_APP_URL } : {}),
      ...(assets ? { assets } : {}),
      ...(assistant ? { assistant } : {}),
      ...(renderer ? { renderer } : {}),
      domains: { ...(env.BASE_DOMAIN ? { baseDomain: env.BASE_DOMAIN } : {}), ...(env.DOMAIN_CNAME_TARGET ? { cnameTarget: env.DOMAIN_CNAME_TARGET } : {}) },
    });
    return app.fetch(request);
  },
};
