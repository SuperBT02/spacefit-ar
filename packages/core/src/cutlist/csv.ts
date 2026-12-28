import { toUnit, type DisplayUnit } from '@spacefit/core/units';
import type { CutList, CutPart, PartKind, PartNote } from './cutlist';

export const PART_KIND_LABELS: Record<PartKind, string> = {
  board: 'Panneau',
  block: 'Bloc',
  rod: 'Rond plein',
  tube: 'Tube',
  sphere: 'Sphère',
};

export const PART_NOTE_LABELS: Record<PartNote, string> = {
  machined: 'Usinage à prévoir : cote d’encombrement',
  envelope: 'Cote d’encombrement, à vérifier',
  hollowed: 'Pièce évidée : cote d’encombrement',
};

const number = (value: number): string => String(value).replace('.', ',');
/** Guillemets doublés, champ entouré s'il contient un séparateur : format CSV standard. */
const cell = (value: string): string => (/[";\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** Deuxième cote lisible : largeur d'un panneau, diamètre d'un rond, côté d'un tube. */
export function describeSection(part: CutPart): 'width' | 'diameter' {
  return part.kind === 'rod' || part.kind === 'tube' || part.kind === 'sphere' ? 'diameter' : 'width';
}

/**
 * Export tableur de la fiche de débit. Séparateur point-virgule et virgule décimale : c'est
 * ce qu'attendent Excel et LibreOffice en français. Le préfixe BOM garde les accents.
 */
export function cutListToCsv(list: CutList, unit: DisplayUnit = 'cm'): string {
  const header = ['Repère', 'Pièce', 'Type', 'Quantité', `Longueur (${unit})`, `Largeur ou diamètre (${unit})`, `Épaisseur (${unit})`, 'Matière', 'Remarque'];
  const rows = list.parts.map((part) => [
    part.ref,
    part.name,
    PART_KIND_LABELS[part.kind],
    String(part.quantity),
    number(toUnit(part.length, unit)),
    number(toUnit(part.width, unit)),
    part.thickness === null ? '' : number(toUnit(part.thickness, unit)),
    part.materialLabel,
    part.notes.map((note) => PART_NOTE_LABELS[note]).join(' ; '),
  ]);
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}
