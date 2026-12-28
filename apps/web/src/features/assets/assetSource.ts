import { setAssetFileSource } from '@/three/assets/assetModels';
import { getAssetFile, getGuestAssetFile } from './api';

/** Projet que ce navigateur a ouvert comme client final, s'il y en a un. */
let guestProjectId: string | null = null;

/**
 * Dit au moteur 3D où lire les modèles des fichiers importés : l'API de l'atelier connecté,
 * et, pour un client final, l'accès invité de SON projet. L'API vérifie les deux ; ici on ne
 * fait que choisir la porte.
 */
export function connectAssetSource(): void {
  setAssetFileSource(async (assetId, kind) => {
    if (guestProjectId === null) return getAssetFile(undefined, assetId, kind);
    try {
      return await getGuestAssetFile(guestProjectId, assetId, kind);
    } catch {
      // Un artisan qui ouvre le lien de son propre client lit le fichier par son atelier.
      return getAssetFile(undefined, assetId, kind);
    }
  });
}

/** La page du client final annonce son projet avant d'afficher un meuble importé. */
export function announceGuestProject(projectId: string): void {
  if (guestProjectId === projectId) return;
  guestProjectId = projectId;
  connectAssetSource();
}
