import { MAX_ASSET_BYTES } from '@spacefit/contracts';

const MEGABYTE = 1024 * 1024;

/** Plafond par fichier, en octets : 200 Mo, ou moins si l'environnement le fixe (`VITE_MAX_ASSET_MB`). */
export function maxAssetBytes(setting: string | undefined = import.meta.env.VITE_MAX_ASSET_MB): number {
  const megabytes = Number(setting);
  return Number.isFinite(megabytes) && megabytes > 0 ? Math.min(Math.floor(megabytes * MEGABYTE), MAX_ASSET_BYTES) : MAX_ASSET_BYTES;
}

/** Le plafond en Mo entiers, pour les messages. */
export function maxAssetMegabytes(setting?: string): number {
  return Math.floor(maxAssetBytes(setting) / MEGABYTE);
}
