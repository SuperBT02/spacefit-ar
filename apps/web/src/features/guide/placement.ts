/** Rectangle à l'écran, en pixels CSS. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export type CardPlacement =
  /** Téléphone : la carte tient toute la largeur, en bas ou en haut. */
  | { mode: 'sheet'; edge: 'bottom' | 'top' }
  /** Ordinateur : la carte flotte à côté de l'élément montré, ou au centre sans élément. */
  | { mode: 'float'; left: number; top: number };

/** Largeur à partir de laquelle la carte flotte (la même que `md` de Tailwind). */
export const FLOAT_FROM = 768;
const GAP = 18;
const EDGE = 16;

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Où poser la carte du guide. Elle ne couvre jamais l'élément qu'elle montre tant qu'il reste
 * de la place : à droite, à gauche, dessous, puis dessus. Sur téléphone, elle va en bas, sauf
 * si l'élément montré s'y trouve.
 */
export function placeCard(target: Box | null, viewport: Size, card: Size): CardPlacement {
  if (viewport.width < FLOAT_FROM) {
    const middle = target ? target.top + target.height / 2 : 0;
    return { mode: 'sheet', edge: target && middle > viewport.height / 2 ? 'top' : 'bottom' };
  }
  if (!target) {
    return { mode: 'float', left: Math.round((viewport.width - card.width) / 2), top: Math.round(Math.max(EDGE, (viewport.height - card.height) / 2)) };
  }
  const maxLeft = viewport.width - card.width - EDGE;
  const maxTop = viewport.height - card.height - EDGE;
  const alignedTop = clamp(target.top, EDGE, maxTop);
  const alignedLeft = clamp(target.left, EDGE, maxLeft);
  const right = target.left + target.width + GAP;
  const left = target.left - GAP - card.width;
  const below = target.top + target.height + GAP;
  const above = target.top - GAP - card.height;
  if (right <= maxLeft) return { mode: 'float', left: Math.round(right), top: Math.round(alignedTop) };
  if (left >= EDGE) return { mode: 'float', left: Math.round(left), top: Math.round(alignedTop) };
  if (below <= maxTop) return { mode: 'float', left: Math.round(alignedLeft), top: Math.round(below) };
  if (above >= EDGE) return { mode: 'float', left: Math.round(alignedLeft), top: Math.round(above) };
  // L'élément occupe presque tout l'écran : la carte se pose dans son coin bas droit.
  return { mode: 'float', left: Math.round(Math.max(EDGE, maxLeft)), top: Math.round(Math.max(EDGE, maxTop)) };
}
