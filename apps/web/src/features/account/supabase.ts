import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readAccountEnv } from './env';

let client: SupabaseClient | null | undefined;

/** Client Supabase du navigateur : il ne sert qu'à la session. Les données passent par notre API. */
export function getSupabase(): SupabaseClient | null {
  if (client === undefined) {
    const env = readAccountEnv();
    client = env ? createClient(env.supabaseUrl, env.supabaseKey, { auth: { detectSessionInUrl: false } }) : null;
  }
  return client;
}
