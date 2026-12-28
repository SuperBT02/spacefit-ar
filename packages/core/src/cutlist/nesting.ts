import type { Meters } from '@spacefit/core/units';
import type { CutList, CutPart } from './cutlist';

/**
 * Plan de découpe : répartit les panneaux d'une fiche de débit sur des plaques du commerce.
 * Algorithme « par étagères » (first-fit decreasing height) : simple, déterministe, et ses
 * coupes sont toutes traversantes — donc réalisables à la scie à format.
 */

export interface SheetFormat {
  length: Meters;
  width: Meters;
  /** Épaisseur du trait de scie, perdue entre deux pièces. */
  kerf: Meters;
}

/** Plaque standard 250 × 122 cm, lame de 4 mm. */
export const STANDARD_SHEET: SheetFormat = { length: 2.5, width: 1.22, kerf: 0.004 };

export interface SheetPlacement {
  ref: string;
  /** Position du coin de la pièce sur la plaque (m), origine en haut à gauche. */
  x: Meters;
  y: Meters;
  /** Encombrement sur la plaque : `length` le long de la plaque, `width` en travers. */
  length: Meters;
  width: Meters;
  /** La pièce a été tournée d'un quart de tour (fil du bois en travers). */
  rotated: boolean;
}

export interface Sheet {
  placements: SheetPlacement[];
  /** Part de la plaque réellement utilisée (0…1). */
  fill: number;
}

export interface SheetPlan {
  materialKey: string;
  materialLabel: string;
  materialColor: string;
  thickness: Meters;
  sheets: Sheet[];
  /** Pièces plus grandes qu'une plaque : à faire en deux morceaux ou dans un autre format. */
  oversize: string[];
}

interface Shelf {
  y: number;
  height: number;
  x: number;
}

interface Piece {
  ref: string;
  length: number;
  width: number;
  rotated: boolean;
}

const EPSILON = 1e-6;

/** Oriente la pièce dans le sens de la plaque ; quart de tour seulement si c'est la seule façon. */
function orient(part: CutPart, format: SheetFormat): Piece | null {
  if (part.length <= format.length + EPSILON && part.width <= format.width + EPSILON) {
    return { ref: part.ref, length: part.length, width: part.width, rotated: false };
  }
  if (part.width <= format.length + EPSILON && part.length <= format.width + EPSILON) {
    return { ref: part.ref, length: part.width, width: part.length, rotated: true };
  }
  return null;
}

function packGroup(pieces: Piece[], format: SheetFormat): Sheet[] {
  const sheets: Array<{ shelves: Shelf[]; placements: SheetPlacement[] }> = [];
  // Les plus larges d'abord : chaque étagère prend la hauteur de sa première pièce.
  const ordered = [...pieces].sort((a, b) => b.width - a.width || b.length - a.length);

  const place = (piece: Piece): void => {
    for (const sheet of sheets) {
      for (const shelf of sheet.shelves) {
        if (piece.width <= shelf.height + EPSILON && shelf.x + piece.length <= format.length + EPSILON) {
          sheet.placements.push({ ref: piece.ref, x: shelf.x, y: shelf.y, length: piece.length, width: piece.width, rotated: piece.rotated });
          shelf.x += piece.length + format.kerf;
          return;
        }
      }
      const last = sheet.shelves.at(-1);
      const y = last ? last.y + last.height + format.kerf : 0;
      if (y + piece.width <= format.width + EPSILON) {
        sheet.shelves.push({ y, height: piece.width, x: piece.length + format.kerf });
        sheet.placements.push({ ref: piece.ref, x: 0, y, length: piece.length, width: piece.width, rotated: piece.rotated });
        return;
      }
    }
    sheets.push({
      shelves: [{ y: 0, height: piece.width, x: piece.length + format.kerf }],
      placements: [{ ref: piece.ref, x: 0, y: 0, length: piece.length, width: piece.width, rotated: piece.rotated }],
    });
  };

  ordered.forEach(place);
  const sheetArea = format.length * format.width;
  return sheets.map(({ placements }) => ({
    placements,
    fill: placements.reduce((total, item) => total + item.length * item.width, 0) / sheetArea,
  }));
}

/** Un plan par matière et par épaisseur : on n'achète pas la même plaque pour tout. */
export function planSheets(list: CutList, format: SheetFormat = STANDARD_SHEET): SheetPlan[] {
  const plans = new Map<string, { plan: SheetPlan; pieces: Piece[] }>();
  for (const part of list.parts) {
    if (part.kind !== 'board' || part.thickness === null) continue;
    const key = `${part.materialKey}|${part.thickness}`;
    let entry = plans.get(key);
    if (!entry) {
      entry = {
        plan: { materialKey: part.materialKey, materialLabel: part.materialLabel, materialColor: part.materialColor, thickness: part.thickness, sheets: [], oversize: [] },
        pieces: [],
      };
      plans.set(key, entry);
    }
    const piece = orient(part, format);
    if (!piece) {
      entry.plan.oversize.push(part.ref);
      continue;
    }
    for (let i = 0; i < part.quantity; i += 1) entry.pieces.push(piece);
  }
  return [...plans.values()].map(({ plan, pieces }) => ({ ...plan, sheets: packGroup(pieces, format) }));
}
