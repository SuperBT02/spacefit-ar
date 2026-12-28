import type { Door, Space } from '@spacefit/contracts';
import { cm, formatValue, toCm, type DisplayUnit } from '@spacefit/core/units';

const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const DAY_YEAR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const DAY_TIME = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** « 27 déc. » */
export const shortDate = (iso: string): string => DAY.format(new Date(iso));
/** « 16 décembre 2026 » */
export const longDate = (iso: string): string => DAY_YEAR.format(new Date(iso));
/** « 27 déc. à 18:42 » */
export const dateTime = (iso: string): string => DAY_TIME.format(new Date(iso));

/** Empreinte abrégée pour l'affichage : « 9f3a…c41e ». L'empreinte complète reste en base. */
export const shortHash = (sha256: string): string => `${sha256.slice(0, 4)}…${sha256.slice(-4)}`;

/** « 216 × 40 × 242 cm », avec « ? » pour une cote non renseignée ; `null` si rien n'est saisi. */
export function formatSpace(space: Space | null, unit: DisplayUnit): string | null {
  if (!space || (space.width === null && space.depth === null && space.height === null)) return null;
  return `${[space.width, space.depth, space.height].map((value) => (value === null ? '?' : formatValue(value, unit))).join(' × ')} ${unit}`;
}

export function formatDoor(door: Door | null, unit: DisplayUnit): string | null {
  if (!door || (door.width === null && door.height === null)) return null;
  return `${[door.width, door.height].map((value) => (value === null ? '?' : formatValue(value, unit))).join(' × ')} ${unit}`;
}

/** Texte d'un champ en centimètres pour une longueur en mètres (vide si non renseignée). */
export const toField = (meters: number | null | undefined): string => (meters === null || meters === undefined ? '' : String(toCm(meters)).replace('.', ','));

/**
 * Longueur saisie en centimètres, rendue en mètres. `null` pour un champ vide, `undefined`
 * pour une saisie qui n'est pas une longueur plausible (de 1 mm à 100 m).
 */
export function fromField(text: string): number | null | undefined {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return undefined;
  const meters = cm(Number(trimmed));
  return meters >= 0.001 && meters <= 100 ? Math.round(meters * 10000) / 10000 : undefined;
}

/** Initiales d'un atelier ou d'une personne, pour une pastille. */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
