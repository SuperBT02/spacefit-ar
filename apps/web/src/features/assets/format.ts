import type { AssetPart } from '@spacefit/contracts';

const NUMBER = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const MM = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** « 4,8 Mo », « 620 ko ». */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${NUMBER.format(bytes / (1024 * 1024))} Mo`;
  return `${NUMBER.format(Math.max(1, Math.round(bytes / 1024)))} ko`;
}

/** Écart en millimètres, au centième : « 0,13 mm ». L'écart est un contrôle, pas une cote d'interface. */
export const formatDeviation = (meters: number): string => `${MM.format(meters * 1000)} mm`;
/** Valeur seule, pour un grand chiffre suivi de son unité. */
export const deviationValue = (meters: number): string => MM.format(meters * 1000);
/** Cote en millimètres au centième, pour le tableau de comparaison. */
export const formatMm = (meters: number): string => MM.format(meters * 1000);

export const formatSeconds = (seconds: number): string => (seconds >= 60 ? `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s` : `${NUMBER.format(seconds)} s`);

export interface PartGroup {
  /** Nom commun : « Porte » pour « Porte 1 », « Porte 2 »… */
  name: string;
  partIds: string[];
}

/** Regroupe les pièces de même nom (« Porte 1 » à « Porte 4 ») : une matière se choisit par groupe. */
export function groupParts(parts: readonly AssetPart[]): PartGroup[] {
  const groups = new Map<string, PartGroup>();
  for (const part of parts) {
    const name = part.name.replace(/[\s_.-]*\d+$/, '').trim() || part.name || 'Pièce';
    const group = groups.get(name) ?? { name, partIds: [] };
    group.partIds.push(part.id);
    groups.set(name, group);
  }
  return [...groups.values()];
}
