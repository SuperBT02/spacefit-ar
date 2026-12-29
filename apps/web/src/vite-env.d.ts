/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `saas` active les comptes et la synchronisation ; absent = démo. */
  readonly VITE_TARGET?: string;
  /** Domaine de la plateforme, pour les sous-domaines d'ateliers : `spacefit.app`. Vide tant qu'il n'est pas acheté. */
  readonly VITE_BASE_DOMAIN?: string;
  /** Valeurs publiques par nature (clé « publishable »). Aucun secret ne porte le préfixe VITE_. */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_API_URL?: string;
  /** Plafond par fichier importé, en Mo, quand le stockage de l'environnement impose moins que 200. */
  readonly VITE_MAX_ASSET_MB?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
