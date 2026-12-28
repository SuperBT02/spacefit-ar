import { footprintContains, footprintsCollide, type Footprint } from '@spacefit/core/geometry';
import type { PlacedItem, Placement } from './arStore';
import type { ArSubject } from './subject';

/** Emprise au sol d'un meuble posé. */
export function footprintOf(subject: ArSubject, placement: Placement): Footprint {
  return { x: placement.x, z: placement.z, width: subject.size.width, depth: subject.size.depth, rotation: placement.rotation };
}

/** Meubles de la scène que le meuble manipulé chevauche. */
export function collidingItems(subject: ArSubject | null, placement: Placement, others: readonly PlacedItem[]): PlacedItem[] {
  if (!subject || others.length === 0) return [];
  const active = footprintOf(subject, placement);
  return others.filter((item) => footprintsCollide(active, footprintOf(item.subject, item.placement)));
}

/** Meuble posé sous un point du sol (pour le sélectionner d'un toucher), le plus récent d'abord. */
export function itemAt(others: readonly PlacedItem[], x: number, z: number): PlacedItem | null {
  for (let i = others.length - 1; i >= 0; i -= 1) {
    const item = others[i];
    if (item && footprintContains(footprintOf(item.subject, item.placement), x, z)) return item;
  }
  return null;
}
