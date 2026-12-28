import {
  assetFileResponseSchema,
  assetSchema,
  confirmAssetRequestSchema,
  createAssetResponseSchema,
  listAssetsResponseSchema,
  type Asset,
  type AssetFileKind,
  type AssetFileResponse,
  type ConfirmAssetRequest,
  type CreateAssetResponse,
  type ListAssetsResponse,
  type UploadTarget,
} from '@spacefit/contracts';
import { ApiRequestError, request } from '@/features/account/api';

/* Appels de l'API pour les fichiers importés. L'atelier actif part dans l'en-tête ; l'API le vérifie. */

const path = (assetId: string, rest = ''): string => `/v1/assets/${encodeURIComponent(assetId)}${rest}`;

export function listAssets(orgId: string): Promise<ListAssetsResponse> {
  return request(listAssetsResponseSchema, '/v1/assets', { method: 'GET', orgId });
}

export function getAsset(orgId: string, assetId: string): Promise<Asset> {
  return request(assetSchema, path(assetId), { method: 'GET', orgId });
}

/** Déclare le fichier et reçoit le lien signé où l'envoyer. Rien n'est encore transmis. */
export function createAsset(orgId: string, file: { name: string; sizeBytes: number }): Promise<CreateAssetResponse> {
  return request(createAssetResponseSchema, '/v1/assets', { method: 'POST', orgId, body: file });
}

/**
 * Envoie le fichier tel quel sur son lien signé, avec la progression. Le lien ne vaut que pour
 * ce fichier et cette taille ; aucune session n'accompagne l'envoi.
 */
export function uploadFile(target: UploadTarget, file: Blob, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.url);
    for (const [name, value] of Object.entries(target.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiRequestError(xhr.status === 413 ? 'file_too_large' : 'upload_missing')));
    xhr.onerror = () => reject(new ApiRequestError('network'));
    xhr.send(file);
  });
}

/** L'envoi est terminé : lance l'analyse (ou la relance après une panne du convertisseur). */
export function markUploaded(orgId: string, assetId: string): Promise<Asset> {
  return request(assetSchema, path(assetId, '/uploaded'), { method: 'POST', orgId });
}

/** Confirme l'échelle et la face avant (EF-21) : la conversion ne part qu'ici. */
export function confirmAsset(orgId: string, assetId: string, input: ConfirmAssetRequest): Promise<Asset> {
  return request(assetSchema, path(assetId, '/confirm'), { method: 'POST', orgId, body: confirmAssetRequestSchema.parse(input) });
}

/** Lien signé de courte durée vers l'original ou un modèle converti. `orgId` absent : l'unique atelier du compte. */
export function getAssetFile(orgId: string | undefined, assetId: string, kind: AssetFileKind): Promise<AssetFileResponse> {
  return request(assetFileResponseSchema, path(assetId, `/files/${kind}`), { method: 'GET', ...(orgId === undefined ? {} : { orgId }) });
}

/** Côté client final : modèle d'un fichier présent dans une version partagée de son projet. */
export function getGuestAssetFile(projectId: string, assetId: string, kind: 'web' | 'mobile'): Promise<AssetFileResponse> {
  return request(assetFileResponseSchema, `/v1/guest/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/files/${kind}`, { method: 'GET' });
}
