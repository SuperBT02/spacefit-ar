/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `saas` active les comptes et la synchronisation ; absent = démo. */
  readonly VITE_TARGET?: string;
  /** Valeurs publiques par nature (clé « publishable »). Aucun secret ne porte le préfixe VITE_. */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
