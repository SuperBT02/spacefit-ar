/**
 * Unités — RÈGLE D'OR : 1 unité Three.js = 1 mètre.
 * Tout le core manipule des mètres ; l'UI saisit et affiche en cm ou mm.
 * Toute conversion passe par ce module (jamais de `* 100` épars).
 */

/** Longueur en mètres (unité interne de la scène). */
export type Meters = number;
/** Angle en radians (unité interne). */
export type Radians = number;

export type DisplayUnit = 'cm' | 'mm';

const CM_PER_M = 100;
const MM_PER_M = 1000;

/** Convertit des centimètres en mètres : `cm(80)` → `0.8`. */
export const cm = (value: number): Meters => value / CM_PER_M;
/** Convertit des millimètres en mètres : `mm(18)` → `0.018`. */
export const mm = (value: number): Meters => value / MM_PER_M;

/** Mètres → centimètres, arrondi pour neutraliser le bruit flottant. */
export const toCm = (value: Meters, decimals = 1): number => round(value * CM_PER_M, decimals);
/** Mètres → millimètres entiers. */
export const toMm = (value: Meters): number => Math.round(value * MM_PER_M);

export const toUnit = (value: Meters, unit: DisplayUnit): number =>
  unit === 'cm' ? toCm(value) : toMm(value);

export const fromUnit = (value: number, unit: DisplayUnit): Meters =>
  unit === 'cm' ? cm(value) : mm(value);

export const degToRad = (deg: number): Radians => (deg * Math.PI) / 180;
export const radToDeg = (rad: Radians): number => round((rad * 180) / Math.PI, 2);

export function round(value: number, decimals = 0): number {
  const factor = 10 ** decimals;
  // `+ 0` évite d'afficher "-0".
  return Math.round((value + Number.EPSILON) * factor) / factor + 0;
}

/** Aligne une longueur sur un pas de grille (en mètres). */
export function snap(value: Meters, step: Meters): Meters {
  if (step <= 0) return value;
  return round(Math.round(value / step) * step, 6);
}

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Valeur seule, au format français : `0.805` → `"80,5"`. */
export function formatValue(value: Meters, unit: DisplayUnit = 'cm'): string {
  return numberFormat.format(toUnit(value, unit));
}

/** Valeur + unité : `0.8` → `"80 cm"`. */
export function formatLength(value: Meters, unit: DisplayUnit = 'cm'): string {
  return `${formatValue(value, unit)} ${unit}`;
}

export interface Dimensions {
  /** Largeur — axe X. */
  width: Meters;
  /** Profondeur — axe Z. */
  depth: Meters;
  /** Hauteur — axe Y. */
  height: Meters;
}

/** `L × P × H` : `"220 × 92 × 80 cm"`. */
export function formatDimensions(d: Dimensions, unit: DisplayUnit = 'cm'): string {
  return `${formatValue(d.width, unit)} × ${formatValue(d.depth, unit)} × ${formatValue(d.height, unit)} ${unit}`;
}

/** Volume d'encombrement en m³. */
export const envelopeVolume = (d: Dimensions): number => round(d.width * d.depth * d.height, 3);
