import type { FurnitureKind } from '@spacefit/contracts';
import { normalizeText } from '@/lib/format';

const HINTS: readonly (readonly [string, FurnitureKind])[] = [
  ['table basse', 'table basse'],
  ['meuble tv', 'meuble TV'],
  ['buffet', 'buffet'],
  ['bahut', 'buffet'],
  ['enfilade', 'buffet'],
  ['chaise', 'chaise'],
  ['fauteuil', 'chaise'],
  ['tabouret', 'chaise'],
  ['bureau', 'bureau'],
  ['armoire', 'armoire'],
  ['dressing', 'armoire'],
  ['etagere', 'étagère'],
  ['biblio', 'étagère'],
  ['commode', 'commode'],
  ['canape', 'canapé'],
  ['sofa', 'canapé'],
  ['chevet', 'chevet'],
  ['lit', 'lit'],
  ['console', 'table'],
  ['table', 'table'],
];

/**
 * Type de meuble deviné d'après le nom du fichier. Ce n'est qu'un préréglage de la liste : le
 * nom ne dit rien des cotes, qui viennent toujours de la géométrie (§10.8, règle 1).
 */
export function guessFurnitureKind(fileName: string): FurnitureKind {
  const name = normalizeText(fileName.replace(/[-_.]+/g, ' '));
  return HINTS.find(([hint]) => new RegExp(`(^| )${hint}`).test(name))?.[1] ?? 'autre';
}
