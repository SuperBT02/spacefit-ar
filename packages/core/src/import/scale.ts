/**
 * Échelle d'un fichier importé (EF-21, docs/ARCHITECTURE.md §10.8, règles 2 et 3).
 *
 * Un fichier arrive dans SON unité. L'échelle se décide dans cet ordre : unité déclarée dans le
 * fichier, fenêtre de vraisemblance, gabarit du type de meuble, cote connue saisie par l'artisan.
 * Ce module ne fait que proposer et alerter : l'artisan confirme toujours.
 */
import type { Meters } from '../units';

export type FileUnit = 'mm' | 'cm' | 'm' | 'in';
export type FrontSide = 'front' | 'right' | 'back' | 'left';
export type Axis = 'width' | 'depth' | 'height';

/** Mètres par unité du fichier. */
export const UNIT_TO_METERS: Record<FileUnit, number> = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254 };
export const FILE_UNITS: readonly FileUnit[] = ['mm', 'cm', 'm', 'in'];

/** Cotes hors-tout : L = X, P = Z, H = Y. En unités du fichier ou en mètres selon le contexte. */
export interface Size {
  width: number;
  depth: number;
  height: number;
}

/** Plus grande cote d'un meuble plausible, en mètres. */
export const PLAUSIBLE_RANGE: readonly [Meters, Meters] = [0.25, 3.5];

/** Gabarits par type de meuble : cote contrôlée (hauteur, ou plus grande cote au sol) et bornes en mètres. */
const TEMPLATES: Record<string, { dimension: 'height' | 'span'; min: Meters; max: Meters }> = {
  chaise: { dimension: 'height', min: 0.6, max: 1.3 },
  table: { dimension: 'height', min: 0.6, max: 1.1 },
  'table basse': { dimension: 'height', min: 0.3, max: 0.6 },
  bureau: { dimension: 'height', min: 0.65, max: 1.2 },
  étagère: { dimension: 'span', min: 0.3, max: 2.6 },
  commode: { dimension: 'height', min: 0.5, max: 1.4 },
  buffet: { dimension: 'height', min: 0.6, max: 1.2 },
  armoire: { dimension: 'height', min: 1.4, max: 2.6 },
  canapé: { dimension: 'span', min: 1.2, max: 3.2 },
  lit: { dimension: 'span', min: 1.8, max: 2.3 },
  'meuble TV': { dimension: 'span', min: 0.9, max: 2.4 },
  chevet: { dimension: 'height', min: 0.4, max: 0.8 },
};

const largest = (size: Size): number => Math.max(size.width, size.depth, size.height);

/** Unités qui donnent un meuble de taille plausible. */
export function plausibleUnits(raw: Size): FileUnit[] {
  const [min, max] = PLAUSIBLE_RANGE;
  return FILE_UNITS.filter((unit) => {
    const meters = largest(raw) * UNIT_TO_METERS[unit];
    return meters >= min && meters <= max;
  });
}

export type ScaleAlert = 'ambiguous_unit' | 'implausible_size' | 'outside_template';

export interface ScaleProposal {
  /** Unité proposée ; `null` si rien ne permet de trancher. */
  unit: FileUnit | null;
  alerts: ScaleAlert[];
}

/**
 * Propose une unité. Une unité déclarée est reprise telle quelle, mais signalée si elle donne
 * une taille invraisemblable (un FBX peut déclarer le mètre pour une chaise de 4,70 m).
 */
export function proposeScale(raw: Size, declared: FileUnit | null, furnitureKind?: string): ScaleProposal {
  const candidates = declared ? [declared] : plausibleUnits(raw);
  const [unit] = candidates;
  if (candidates.length !== 1 || unit === undefined) return { unit: null, alerts: ['ambiguous_unit'] };
  const alerts: ScaleAlert[] = [];
  const scale = UNIT_TO_METERS[unit];
  const [min, max] = PLAUSIBLE_RANGE;
  const meters = largest(raw) * scale;
  if (meters < min || meters > max) alerts.push('implausible_size');
  const template = furnitureKind === undefined ? undefined : TEMPLATES[furnitureKind];
  if (template) {
    const value = (template.dimension === 'height' ? raw.height : Math.max(raw.width, raw.depth)) * scale;
    if (value < template.min || value > template.max) alerts.push('outside_template');
  }
  return { unit, alerts };
}

export interface KnownScale {
  /** Mètres par unité du fichier. */
  scale: number;
  /** Unité standard retrouvée, ou `null` si l'échelle est libre. */
  unit: FileUnit | null;
}

/** Écart toléré entre la cote saisie (arrondie au cm) et une unité standard. */
const SNAP_TOLERANCE = 0.02;

/**
 * Échelle déduite d'une cote connue. L'artisan saisit « 160 cm » pour une largeur lue à 1600 :
 * si le rapport colle à une unité standard à 2 % près, on prend l'unité exacte, pas le rapport
 * (sa saisie est arrondie, le fichier ne l'est pas).
 */
export function scaleFromKnownDimension(rawValue: number, known: Meters): KnownScale {
  if (!(rawValue > 0) || !(known > 0)) throw new RangeError('Cote nulle ou négative.');
  const ratio = known / rawValue;
  for (const unit of FILE_UNITS) {
    if (Math.abs(ratio / UNIT_TO_METERS[unit] - 1) <= SNAP_TOLERANCE) return { scale: UNIT_TO_METERS[unit], unit };
  }
  return { scale: ratio, unit: null };
}

/** Quarts de tour autour de Y à appliquer au modèle pour que le côté désigné regarde `+Z`. */
export const FRONT_QUARTER_TURNS: Record<FrontSide, number> = { front: 0, right: -1, back: 2, left: 1 };

/** Cotes une fois la face avant tournée vers `+Z` : un côté latéral échange largeur et profondeur. */
export function orientSize(size: Size, front: FrontSide): Size {
  return front === 'front' || front === 'back' ? { ...size } : { width: size.depth, depth: size.width, height: size.height };
}

/** Axe du fichier qui porte la cote demandée, une fois la face avant choisie. */
export function sourceAxis(axis: Axis, front: FrontSide): Axis {
  if (axis === 'height' || front === 'front' || front === 'back') return axis;
  return axis === 'width' ? 'depth' : 'width';
}

/** Cotes en mètres au dixième de millimètre, comme la base les stocke. */
export function scaledSize(raw: Size, scale: number, front: FrontSide): Size {
  const round = (value: number): number => Math.round(value * scale * 10000) / 10000;
  return orientSize({ width: round(raw.width), depth: round(raw.depth), height: round(raw.height) }, front);
}
