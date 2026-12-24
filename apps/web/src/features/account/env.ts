export interface AccountEnv {
  supabaseUrl: string;
  supabaseKey: string;
  apiUrl: string;
}

/** Réglages de la cible SaaS. `null` si le build n'a pas été configuré : l'écran le dit clairement. */
export function readAccountEnv(): AccountEnv | null {
  const { VITE_SUPABASE_URL: supabaseUrl, VITE_SUPABASE_PUBLISHABLE_KEY: supabaseKey, VITE_API_URL: apiUrl } = import.meta.env;
  if (!supabaseUrl || !supabaseKey || !apiUrl) return null;
  return { supabaseUrl, supabaseKey, apiUrl: apiUrl.replace(/\/+$/, '') };
}
