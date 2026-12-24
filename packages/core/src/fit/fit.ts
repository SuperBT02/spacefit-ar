import { round, type Dimensions, type Meters } from '@spacefit/core/units';

/**
 * Verdict « Ça rentre » : un meuble tient-il dans un emplacement, et passe-t-il la porte ?
 * Calcul pur sur les dimensions hors-tout ; aucune 3D, aucune caméra — il fonctionne sur
 * tout appareil. Toutes les longueurs sont en mètres ; `null` = cote non renseignée.
 */

export interface FitSpace {
  /** Largeur disponible le long du mur. */
  width: Meters | null;
  /** Profondeur disponible depuis le mur. */
  depth: Meters | null;
  /** Hauteur sous plafond, ou sous une étagère, une fenêtre… */
  height: Meters | null;
}

export interface FitDoor {
  width: Meters | null;
  height: Meters | null;
}

export type FitStatus = 'ok' | 'tight' | 'no';
type Axis = keyof Dimensions;

/** En dessous de 2 cm de jeu total sur un axe, la pose est « juste » (plinthes, faux aplomb). */
export const TIGHT_MARGIN: Meters = 0.02;
/** Tolérance de calcul : un meuble de 180 dans 180 « rentre » (au dixième de millimètre). */
const EPSILON = 0.0001;

export interface PlacementCheck {
  status: FitStatus;
  /** Le meuble ne tient qu'en le tournant d'un quart de tour (largeur et profondeur échangées). */
  rotated: boolean;
  /** Encombrement au sol retenu, après un éventuel quart de tour. */
  footprint: { width: Meters; depth: Meters };
  /** Jeu restant sur chaque axe renseigné (négatif = dépassement). */
  slack: Partial<Record<Axis, Meters>>;
  /** Axes en dépassement. */
  exceeded: Axis[];
}

export type DoorCarry =
  | 'upright-lengthwise'
  | 'upright-facing'
  | 'tilted'
  | 'on-end'
  | 'flat'
  | 'flat-on-edge';

export interface DoorCheck {
  status: FitStatus;
  /** Manière de présenter le meuble devant la porte (meilleure solution trouvée). */
  carry: DoorCarry;
  /** Côtés du meuble présentés dans l'ouverture : en largeur et en hauteur de porte. */
  across: Meters;
  upward: Meters;
  /** Jeu restant dans l'ouverture (négatif = ne passe pas). */
  slack: { width: Meters; height: Meters };
}

export interface FitVerdict {
  /** Synthèse : le pire des contrôles effectués ; `null` si rien n'est renseigné. */
  status: FitStatus | null;
  placement: PlacementCheck | null;
  door: DoorCheck | null;
}

const r = (value: number): number => round(value, 5);

function statusOf(slacks: readonly number[]): FitStatus {
  if (slacks.some((slack) => slack < -EPSILON)) return 'no';
  return slacks.some((slack) => slack < TIGHT_MARGIN - EPSILON) ? 'tight' : 'ok';
}

const RANK: Record<FitStatus, number> = { ok: 0, tight: 1, no: 2 };
const worst = (a: FitStatus, b: FitStatus): FitStatus => (RANK[a] >= RANK[b] ? a : b);

function placementFor(object: Dimensions, space: FitSpace, rotated: boolean): PlacementCheck {
  const footprint = rotated ? { width: object.depth, depth: object.width } : { width: object.width, depth: object.depth };
  const slack: Partial<Record<Axis, Meters>> = {};
  if (space.width !== null) slack.width = r(space.width - footprint.width);
  if (space.depth !== null) slack.depth = r(space.depth - footprint.depth);
  if (space.height !== null) slack.height = r(space.height - object.height);
  const axes = Object.keys(slack) as Axis[];
  return {
    status: statusOf(axes.map((axis) => slack[axis] ?? 0)),
    rotated,
    footprint,
    slack,
    exceeded: axes.filter((axis) => (slack[axis] ?? 0) < -EPSILON),
  };
}

/** Le meuble tient-il dans l'emplacement ? Essaie aussi le quart de tour s'il le faut. */
export function checkPlacement(object: Dimensions, space: FitSpace): PlacementCheck | null {
  if (space.width === null && space.depth === null && space.height === null) return null;
  const straight = placementFor(object, space, false);
  if (straight.status !== 'no') return straight;
  const turned = placementFor(object, space, true);
  // Le quart de tour n'est proposé que s'il résout le problème.
  return turned.status === 'no' ? straight : turned;
}

/**
 * Le meuble passe-t-il par l'ouverture de la porte ? On le présente de toutes les façons
 * possibles (deux de ses trois cotes dans l'ouverture, la troisième dans le sens de la
 * marche) et on garde celle qui laisse le plus de jeu. Les virages d'un couloir ou d'un
 * escalier ne sont pas modélisés.
 */
export function checkDoor(object: Dimensions, door: FitDoor): DoorCheck | null {
  if (door.width === null && door.height === null) return null;
  const doorWidth = door.width ?? Infinity;
  const doorHeight = door.height ?? Infinity;
  const { width, depth, height } = object;
  // Du plus naturel au plus acrobatique : à jeu égal, la première façon l'emporte.
  const candidates: ReadonlyArray<{ carry: DoorCarry; across: number; upward: number }> = [
    { carry: 'upright-lengthwise', across: depth, upward: height },
    { carry: 'upright-facing', across: width, upward: height },
    { carry: 'tilted', across: height, upward: depth },
    { carry: 'on-end', across: depth, upward: width },
    { carry: 'flat', across: width, upward: depth },
    { carry: 'flat-on-edge', across: height, upward: width },
  ];
  let best: DoorCheck | null = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const slackWidth = doorWidth - candidate.across;
    const slackHeight = doorHeight - candidate.upward;
    const score = Math.min(slackWidth, slackHeight);
    const status = statusOf([slackWidth, slackHeight].filter(Number.isFinite));
    // Une façon qui passe sans forcer suffit : inutile de proposer plus acrobatique.
    const better = best === null || RANK[status] < RANK[best.status] || (RANK[status] === RANK[best.status] && status === 'no' && score > bestScore);
    if (better) {
      best = {
        status,
        carry: candidate.carry,
        across: candidate.across,
        upward: candidate.upward,
        slack: { width: Number.isFinite(slackWidth) ? r(slackWidth) : Infinity, height: Number.isFinite(slackHeight) ? r(slackHeight) : Infinity },
      };
      bestScore = score;
    }
    if (best?.status === 'ok') break;
  }
  return best;
}

export function computeFitVerdict(object: Dimensions, space: FitSpace, door: FitDoor): FitVerdict {
  const placement = checkPlacement(object, space);
  const doorCheck = checkDoor(object, door);
  const statuses = [placement?.status, doorCheck?.status].filter((status): status is FitStatus => status !== undefined);
  return {
    status: statuses.length === 0 ? null : statuses.reduce(worst),
    placement,
    door: doorCheck,
  };
}
