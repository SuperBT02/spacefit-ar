import { createApp } from './app';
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
}

/** Point d'entrée Cloudflare Workers. */
export default {
  fetch(request: Request, env: Bindings): Response | Promise<Response> {
    const app = createApp(supabaseBackend({ url: env.SUPABASE_URL, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }), {
      allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      mailer: env.RESEND_API_KEY && env.MAIL_FROM ? resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM }) : noMailer,
      ...(env.WEB_APP_URL ? { webUrl: env.WEB_APP_URL } : {}),
    });
    return app.fetch(request);
  },
};
