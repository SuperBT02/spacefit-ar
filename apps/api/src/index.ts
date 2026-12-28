import { createApp } from './app';
import { supabaseBackend } from './supabaseBackend';

interface Bindings {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  /** Origines du front autorisées, séparées par des virgules. */
  ALLOWED_ORIGINS?: string;
}

/** Point d'entrée Cloudflare Workers. */
export default {
  fetch(request: Request, env: Bindings): Response | Promise<Response> {
    const app = createApp(supabaseBackend({ url: env.SUPABASE_URL, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }), {
      allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    });
    return app.fetch(request);
  },
};
